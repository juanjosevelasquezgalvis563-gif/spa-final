import Resena from "../models/reseña.js";
import Cita from "../models/citas.js";
import Usuario from "../models/Usuario.js";
import Servicio from "../models/servicios.js";
import db from "../config/db.js";
import MovimientoPuntos from "../models/MovimientoPuntos.js";

export async function crearResena(req, res) {
    try {
        const usuarioId = req.user.id;
        const { cita_id, calificacion, comentario } = req.body;

        if (calificacion === 0) {
            return res.status(400).json({
                message: "Selecciona una calificacion"
            })
        }

        if (!Number.isInteger(calificacion) || calificacion < 1 || calificacion > 5) {
            return res.status(400).json({
                message: "La calificación debe estar entre 1 y 5 estrellas"
            });
        }

        if (comentario != null && (typeof comentario !== "string" || comentario.length > 500)) {
            return res.status(400).json({
                message: "El comentario no puede superar los 500 caracteres"
            });
        }

        if (!Number.isInteger(cita_id) || cita_id <= 0) {
            return res.status(400).json({
                message: "Debes seleccionar una cita válida"
            });
        }

        const resultado = await db.transaction(async (transaction) => {
            const cita = await Cita.findOne({
                where: { id: cita_id, usuario_id: usuarioId, estado: "finalizada" },
                transaction,
                lock: transaction.LOCK.UPDATE
            });
            if (!cita) {
                return { error: "La cita no existe, no te pertenece o no está finalizada", status: 400 };
            }

            const resenaExistente = await Resena.findOne({
                where: { cita_id },
                transaction,
                lock: transaction.LOCK.UPDATE
            });
            if (resenaExistente) {
                return { error: "Esta cita ya tiene una reseña. Selecciona otra cita finalizada.", status: 409 };
            }

            const resena = await Resena.create({
                usuario_id: usuarioId,
                cita_id,
                calificacion,
                comentario: comentario?.trim() || null
            }, { transaction });

            // Si ya hay acumulación por esta cita, suma el bono ahí para evitar
            // chocar con bases que tengan cita_id único en movimientos_puntos.
            const movimientosCita = await MovimientoPuntos.findAll({
                where: { usuario_id: usuarioId, cita_id, tipo: "acumulacion" },
                order: [["id", "ASC"]],
                transaction,
                lock: transaction.LOCK.UPDATE
            });
            const normalizar = (texto) => String(texto || "")
                .normalize("NFD")
                .replace(/[\u0300-\u036f]/g, "")
                .toLowerCase();
            const yaAcreditado = movimientosCita.some((movimiento) => {
                const descripcion = normalizar(movimiento.descripcion);
                return descripcion.includes("5 puntos por publicar una resena valida")
                    || descripcion.includes("5 puntos por resena");
            });

            let puntosGanados = 0;
            if (!yaAcreditado) {
                const movimientoBase = movimientosCita[0];
                const marcaResena = "5 puntos por reseña";
                if (movimientoBase) {
                    const descripcionBase = String(movimientoBase.descripcion || "Puntos acumulados");
                    await movimientoBase.update({
                        puntos: Number(movimientoBase.puntos) + 5,
                        descripcion: `${descripcionBase.slice(0, 255 - marcaResena.length - 3)} | ${marcaResena}`
                    }, { transaction, fields: ["puntos", "descripcion"] });
                } else {
                    await MovimientoPuntos.create({
                        usuario_id: usuarioId,
                        cita_id,
                        tipo: "acumulacion",
                        puntos: 5,
                        descripcion: "5 puntos por publicar una reseña válida",
                        fecha_creacion: new Date()
                    }, { transaction });
                }
                puntosGanados = 5;
            }

            return { resena, puntosGanados };
        });
        if (resultado?.error) {
            return res.status(resultado.status).json({ message: resultado.error });
        }

        return res.status(201).json({
            message: "Reseña registrada correctamente",
            puntos_ganados: resultado.puntosGanados,
            resena: resultado.resena
        });
    } catch (error) {
        console.error("Error al registrar reseña:", error);

        if (error.name === "SequelizeUniqueConstraintError") {
            const citaIdError = Number(req.body?.cita_id);
            const camposUnicos = Object.keys(error.fields || {});
            const indice = String(
                error.original?.constraint
                || error.original?.index
                || error.original?.sqlMessage
                || ""
            ).toLowerCase();
            const sqlError = String(error.sql || error.original?.sql || "").toLowerCase();
            const tablaError = String(error.table || error.model?.tableName || "").toLowerCase();
            const perteneceAResenas = tablaError === "resenas"
                || /(?:insert\s+into|update)\s+`?resenas`?\b/.test(sqlError);
            const perteneceAMovimientos = tablaError === "movimientos_puntos"
                || /(?:insert\s+into|update)\s+`?movimientos_puntos`?\b/.test(sqlError);
            const movimientoCitaDuplicado = perteneceAMovimientos && (
                camposUnicos.some((campo) => campo.toLowerCase() === "cita_id")
                || indice.includes("cita_id")
                || indice.includes("cita")
            );
            const duplicadoDeCita = perteneceAResenas && (
                camposUnicos.some((campo) => campo.toLowerCase() === "cita_id")
                || indice.includes("cita_id")
                || indice.includes("cita")
            );

            if (movimientoCitaDuplicado) {
                console.error("La tabla movimientos_puntos impide otro movimiento para la cita:", {
                    cita_id: citaIdError,
                    indice,
                    sqlError
                });
                return res.status(500).json({
                    message: "La base de datos impide guardar los puntos de esta cita por un índice único en movimientos_puntos."
                });
            }

            if (duplicadoDeCita) {
                const resenaDeLaCita = await Resena.findOne({ where: { cita_id: citaIdError } });
                if (!resenaDeLaCita) {
                    console.error("La base reportó cita_id duplicado pero no existe una reseña para esa cita.", {
                        cita_id: citaIdError,
                        camposUnicos,
                        indice
                    });
                    return res.status(503).json({
                        message: "La base de datos tiene un índice de reseñas desactualizado. Ejecuta la migración 20261130_resenas_unicas_por_cita.sql."
                    });
                }
                return res.status(409).json({
                    message: "Esta cita ya tiene una reseña. Selecciona otra cita finalizada."
                });
            }

            console.error("La tabla resenas rechazó el registro por un índice único distinto a cita_id:", {
                camposUnicos,
                indice,
                tablaError: tablaError || "no identificada",
                sqlError
            });
            return res.status(500).json({
                message: "No se pudo registrar la reseña y acreditar sus puntos por una restricción de la base de datos."
            });
        }

        return res.status(500).json({
            message: "Error al registrar la reseña"
        });
    }
}

export async function obtenerResenas(req, res) {
    try {
        res.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
        const resenas = await Resena.findAll({
            where: {
                usuario_id: req.user.id
            },
            include: [
                {
                    model: Cita,
                    as: "cita",
                    attributes: ["id", "fecha", "empleado_id", "servicio_id"],
                    include: [
                        {
                            model: Usuario,
                            as: "empleado",
                            attributes: ["nombre"]
                        },
                        {
                            model: Servicio,
                            attributes: ["nombre"]
                        }
                    ]
                }
            ],
            order: [["fecha_creacion", "DESC"]]
        });

        const total = resenas.length;

        const promedio = total > 0
            ? Number((
                resenas.reduce((suma, resena) => suma + resena.calificacion, 0) / total
            ).toFixed(1))
            : 0;

        return res.status(200).json({
            total,
            promedio,
            resenas
        });

    } catch (error) {
        console.error("Error al obtener reseñas:", error);

        return res.status(500).json({
            message: "Error al consultar las reseñas"
        });
    }
}
