import Resena from "../models/reseña.js";
import Cita from "../models/citas.js";
import Usuario from "../models/Usuario.js";
import Servicio from "../models/servicios.js";
import db from "../config/db.js";
import { QueryTypes } from "sequelize";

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

        const resena = await db.transaction(async (transaction) => {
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

            return resena;
        });
        if (resena?.error) {
            return res.status(resena.status).json({ message: resena.error });
        }

        let puntosGanados = 5;
        try {
            await db.query(
                `INSERT INTO movimientos_puntos
                    (usuario_id, cita_id, tipo, puntos, descripcion, fecha_creacion)
                 VALUES (:usuarioId, :citaId, 'acumulacion', 5, :descripcion, NOW())`,
                {
                    replacements: {
                        usuarioId,
                        citaId: resena.cita_id,
                        descripcion: "5 puntos por publicar una reseña válida"
                    },
                    type: QueryTypes.INSERT
                }
            );
        } catch (errorPuntos) {
            puntosGanados = 0;
            console.error("La reseña se publicó, pero no se pudieron acreditar los puntos:", errorPuntos);
        }

        return res.status(201).json({
            message: puntosGanados > 0
                ? "Reseña registrada correctamente"
                : "Reseña publicada correctamente. No fue posible acreditar los puntos en este momento.",
            puntos_ganados: puntosGanados,
            resena
        });
    } catch (error) {
        console.error("Error al registrar reseña:", error);

        const errorSql = String(error.original?.sqlMessage || error.message || "");
        if (/unknown column.*(?:cita_id|resena_id)|(?:cita_id|resena_id).*doesn't exist/i.test(errorSql)) {
            return res.status(503).json({
                message: "Falta actualizar movimientos_puntos en la base de datos. Ejecuta la migración 20261130_movimientos_puntos_resenas.sql y vuelve a intentar."
            });
        }

        if (error.name === "SequelizeUniqueConstraintError") {
            const citaIdError = Number(req.body?.cita_id);
            const camposUnicos = Object.keys(error.fields || {});
            const indice = String(
                error.original?.constraint
                || error.original?.index
                || error.original?.sqlMessage
                || ""
            ).toLowerCase();
            const duplicadoDeCita = camposUnicos.some((campo) => campo.toLowerCase() === "cita_id")
                || indice.includes("cita_id")
                || indice.includes("cita");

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
                indice
            });
            return res.status(500).json({
                message: "No se pudo guardar la reseña por una restricción de la base de datos. Revisa que resenas permita varias reseñas por usuario y tenga cita_id único."
            });
        }

        return res.status(500).json({
            message: "Error al registrar la reseña"
        });
    }
}

export async function obtenerResenasPublicas(req, res) {
    try {
        const resenas = await Resena.findAll({
            where: { estado: "visible" },
            attributes: ["id", "cita_id", "calificacion", "comentario", "fecha_creacion"],
            include: [{
                model: Cita,
                as: "cita",
                attributes: ["id", "servicio_id", "empleado_id"],
                include: [
                    { model: Usuario, as: "empleado", attributes: ["nombre"] },
                    { model: Servicio, attributes: ["nombre"] }
                ]
            }],
            order: [["fecha_creacion", "DESC"]]
        });
        return res.status(200).json({ total: resenas.length, resenas });
    } catch (error) {
        console.error("Error al obtener las reseñas públicas:", error);
        return res.status(500).json({ message: "No se pudieron cargar las reseñas." });
    }
}

export async function obtenerResenas(req, res) {
    try {
        const resenas = await Resena.findAll({
            where: {
                usuario_id: req.user.id,
                estado: "visible"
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
