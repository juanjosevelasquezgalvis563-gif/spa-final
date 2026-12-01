import db from "../config/db.js";

import MovimientoPuntos from "../models/MovimientoPuntos.js";
import Usuario from "../models/Usuario.js";
import Cita from "../models/citas.js";
import Servicio from "../models/servicios.js";
import Pago from "../models/pagos.js";
import Resena from "../models/reseña.js";
import { Op } from "sequelize";

const DESCRIPCION_PUNTOS_RESENA = "5 puntos por publicar una reseña válida";
const MARCA_PUNTOS_RESENA = "5 puntos por reseña";

function movimientoAcreditaResena(descripcion) {
    const texto = String(descripcion || "").toLocaleLowerCase("es");
    return texto.includes(DESCRIPCION_PUNTOS_RESENA.toLocaleLowerCase("es"))
        || texto.includes(MARCA_PUNTOS_RESENA.toLocaleLowerCase("es"));
}

function descripcionConPuntosResena(descripcion) {
    const texto = String(descripcion || "Puntos acumulados");
    if (movimientoAcreditaResena(texto)) return texto.slice(0, 255);
    const sufijo = ` | ${MARCA_PUNTOS_RESENA}`;
    return `${texto.slice(0, 255 - sufijo.length)}${sufijo}`;
}



export const NIVELES_DESCUENTO = {
    5: {
        puntos: 300,
        porcentaje: 5,
        descuentoMaximo: 6000
        
    },
    10: {
        puntos: 600,
        porcentaje: 10,
        descuentoMaximo: 12000
    },
    15: {
        puntos: 900,
        porcentaje: 15,
        descuentoMaximo: 18000
    }
};

export async function asegurarPuntosPorResenas(usuarioId) {
    return db.transaction(async (transaction) => {
        const usuario = await Usuario.findByPk(usuarioId, {
            transaction,
            lock: transaction.LOCK.UPDATE
        });
        if (!usuario) return [];

        const resenas = await Resena.findAll({
            where: { usuario_id: usuarioId },
            attributes: ["id", "cita_id"],
            transaction
        });
        const citaIdsCandidatas = [...new Set(resenas.map((resena) => Number(resena.cita_id)).filter((id) => id > 0))];
        if (!citaIdsCandidatas.length) return [];
        const citasFinalizadas = await Cita.findAll({
            where: {
                id: { [Op.in]: citaIdsCandidatas },
                usuario_id: usuarioId,
                estado: "finalizada"
            },
            attributes: ["id"],
            transaction
        });
        const citaIds = citasFinalizadas.map((cita) => Number(cita.id));
        if (!citaIds.length) return [];
        const citasElegibles = new Set(citaIds);

        const movimientos = await MovimientoPuntos.findAll({
            where: {
                usuario_id: usuarioId,
                [Op.or]: [
                    { cita_id: { [Op.in]: citaIds } },
                    { cita_id: null }
                ],
                tipo: "acumulacion"
            },
            attributes: ["id", "cita_id", "puntos", "descripcion"],
            transaction,
            lock: transaction.LOCK.UPDATE
        });
        const movimientosPorCita = new Map();
        for (const movimiento of movimientos) {
            const citaId = Number(movimiento.cita_id);
            if (citaId > 0) {
                const filas = movimientosPorCita.get(citaId) || [];
                filas.push(movimiento);
                movimientosPorCita.set(citaId, filas);
            }
        }
        const movimientosSinCita = movimientos.filter((movimiento) =>
            !movimiento.cita_id
            && Number(movimiento.puntos) === 5
            && movimientoAcreditaResena(movimiento.descripcion)
        );
        const citasConPuntos = new Set();
        for (const resena of resenas) {
            const citaId = Number(resena.cita_id);
            if (!citaId || !citasElegibles.has(citaId)) continue;
            const movimientosCita = movimientosPorCita.get(citaId) || [];
            if (movimientosCita.some((movimiento) => movimientoAcreditaResena(movimiento.descripcion))) {
                citasConPuntos.add(citaId);
                continue;
            }
            const movimientoAnterior = movimientosSinCita.shift();
            const movimientoBase = movimientosCita[0];

            if (movimientoAnterior && movimientoBase) {
                await movimientoBase.update({
                    puntos: Number(movimientoBase.puntos) + 5,
                    descripcion: descripcionConPuntosResena(movimientoBase.descripcion)
                }, { transaction, fields: ["puntos", "descripcion"] });
                await movimientoAnterior.destroy({ transaction });
                movimientoBase.puntos = Number(movimientoBase.puntos) + 5;
                movimientoBase.descripcion = descripcionConPuntosResena(movimientoBase.descripcion);
                movimientosCita[0] = movimientoBase;
                citasConPuntos.add(citaId);
            } else if (movimientoAnterior) {
                await movimientoAnterior.update({
                    cita_id: citaId,
                    descripcion: descripcionConPuntosResena(movimientoAnterior.descripcion)
                }, {
                    transaction,
                    fields: ["cita_id", "descripcion"]
                });
                movimientosPorCita.set(citaId, [movimientoAnterior]);
                citasConPuntos.add(citaId);
            } else if (movimientoBase) {
                const puntosActualizados = Number(movimientoBase.puntos) + 5;
                const descripcionActualizada = descripcionConPuntosResena(movimientoBase.descripcion);
                await movimientoBase.update({
                    puntos: puntosActualizados,
                    descripcion: descripcionActualizada
                }, { transaction, fields: ["puntos", "descripcion"] });
                movimientosCita[0] = movimientoBase;
                citasConPuntos.add(citaId);
            } else {
                const movimientoNuevo = await MovimientoPuntos.create({
                    usuario_id: usuarioId,
                    cita_id: citaId,
                    tipo: "acumulacion",
                    puntos: 5,
                    descripcion: DESCRIPCION_PUNTOS_RESENA,
                    fecha_creacion: new Date()
                }, {
                    transaction,
                    fields: ["usuario_id", "cita_id", "tipo", "puntos", "descripcion", "fecha_creacion"]
                });
                movimientosPorCita.set(citaId, [movimientoNuevo]);
                citasConPuntos.add(citaId);
            }
        }

        return [...citasConPuntos];
    });
}


export async function calcularSaldo(usuarioId, transaction = null) {
    const movimientos = await MovimientoPuntos.findAll({
        where: { usuario_id: usuarioId },
        order: [["fecha_creacion", "DESC"]],
        ...(transaction ? { transaction } : {})
    });

    let saldo = 0;

    for (const movimiento of movimientos) {
        const puntos = Number(movimiento.puntos);

        if (movimiento.tipo === "acumulacion" ||
            movimiento.tipo === "ajuste") {
            saldo += puntos;
        }

        if (movimiento.tipo === "canje") {
            saldo -= puntos;
        }
    }

    return { saldo, movimientos };
}


export async function obtenerFidelizacion(req, res) {
    try {
        res.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
        const usuarioId = req.user.id;

        try {
            await asegurarPuntosPorResenas(usuarioId);
        } catch (errorPuntosResenas) {
            // Un fallo al reparar puntos de reseñas no debe impedir consultar el saldo existente.
            console.error("No se pudieron sincronizar los puntos de reseñas:", errorPuntosResenas);
        }

        const { saldo, movimientos } = await calcularSaldo(usuarioId);

        let descuentoDisponible = 0;

        for (const nivel of [5, 10, 15]) {
            if (saldo >= NIVELES_DESCUENTO[nivel].puntos) {
                descuentoDisponible = nivel;
            }
        }

        const nivel = NIVELES_DESCUENTO[descuentoDisponible];

        return res.status(200).json({
            saldo_puntos: saldo,
            descuentoDisponible,
            descuentoMaximo: nivel?.descuentoMaximo || 0,
            niveles: Object.values(NIVELES_DESCUENTO),
            historial: movimientos
        });

    } catch (error) {
        console.error("Error fidelización:", error);

        return res.status(500).json({
            message: "Error al consultar la fidelización."
        });
    }
}


export async function canjearDescuento(req, res) {
    try {
        const usuarioId = req.user.id;
        const citaId = Number(req.body.cita_id);
        const porcentaje = Number(req.body.porcentaje);

        const nivel = NIVELES_DESCUENTO[porcentaje];

        if (
            !Number.isInteger(citaId) ||
            citaId <= 0 ||
            !nivel
        ) {
            return res.status(400).json({
                message: "Los datos del descuento no son válidos."
            });
        }

        const resultado = await db.transaction(async (transaction) => {

            const usuario = await Usuario.findByPk(usuarioId, {
                transaction,
                lock: transaction.LOCK.UPDATE
            });

            if (!usuario) {
                return {
                    error: "Usuario no encontrado.",
                    status: 404
                };
            }

            const cita = await Cita.findOne({
                where: {
                    id: citaId,
                    usuario_id: usuarioId,
                    estado: ["pendiente", "confirmada"]
                },
                transaction,
                lock: transaction.LOCK.UPDATE
            });

            if (!cita) {
                return {
                    error: "La cita no existe, no te pertenece o no permite descuentos.",
                    status: 404
                };
            }

            if (Number(cita.descuento_porcentaje) > 0) {
                return {
                    error: "Esta cita ya tiene un descuento aplicado.",
                    status: 409
                };
            }

           
            const pagoExistente = await Pago.findOne({
                where: { cita_id: citaId },
                transaction
            });

            if (pagoExistente) {
                return {
                    error: "Esta cita ya tiene un pago registrado.",
                    status: 409
                };
            }

            const { saldo } = await calcularSaldo(
                usuarioId,
                transaction
            );

            if (saldo < nivel.puntos) {
                return {
                    error: "No tienes suficientes puntos.",
                    status: 400
                };
            }

            const servicio = await Servicio.findByPk(
                cita.servicio_id,
                { transaction }
            );

            if (!servicio) {
                return {
                    error: "No se encontró el servicio.",
                    status: 404
                };
            }

            const precioOriginal = Math.round(
                Number(cita.precio_original) > 0
                    ? Number(cita.precio_original)
                    : Number(servicio.precio)
            );

            if (
                !Number.isFinite(precioOriginal) ||
                precioOriginal <= 0
            ) {
                return {
                    error: "El precio del servicio no es válido.",
                    status: 400
                };
            }

            const descuento = Math.min(
                Math.round(precioOriginal * porcentaje / 100),
                nivel.descuentoMaximo
            );

            const precioFinal = precioOriginal - descuento;

            cita.precio_original = precioOriginal;
            cita.descuento_porcentaje = porcentaje;
            cita.descuento_valor = descuento;
            cita.precio_final = precioFinal;

            await cita.save({ transaction });

            await MovimientoPuntos.create({
                usuario_id: usuarioId,
                cita_id: citaId,
                tipo: "canje",
                puntos: nivel.puntos,
                descripcion:
                    `Canje ${porcentaje}% de descuento. ` +
                    `Descuento: $${descuento} COP`
            }, { transaction });

            return {
                porcentaje,
                puntos_utilizados: nivel.puntos,
                saldo_puntos: saldo - nivel.puntos,
                precio_original: precioOriginal,
                descuento_aplicado: descuento,
                precio_final: precioFinal
            };
        });

        if (resultado.error) {
            return res.status(resultado.status).json({
                message: resultado.error
            });
        }

        return res.status(200).json({
            message: "Descuento aplicado correctamente a tu cita.",
            ...resultado
        });

    } catch (error) {
        console.error("Error al canjear descuento:", error);

        return res.status(500).json({
            message: "Error al realizar el canje."
        });
    }
}
