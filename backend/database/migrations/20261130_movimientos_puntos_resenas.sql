-- Permite vincular los puntos otorgados con la cita y la reseña que los generó.
-- Se puede ejecutar más de una vez: solo agrega columnas o índices faltantes.

SET @existe_cita_id = (
    SELECT COUNT(*)
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'movimientos_puntos'
      AND column_name = 'cita_id'
);
SET @sql_cita_id = IF(
    @existe_cita_id = 0,
    'ALTER TABLE `movimientos_puntos` ADD COLUMN `cita_id` INT NULL',
    'SELECT 1'
);
PREPARE agregar_cita_id FROM @sql_cita_id;
EXECUTE agregar_cita_id;
DEALLOCATE PREPARE agregar_cita_id;

SET @existe_resena_id = (
    SELECT COUNT(*)
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'movimientos_puntos'
      AND column_name = 'resena_id'
);
SET @sql_resena_id = IF(
    @existe_resena_id = 0,
    'ALTER TABLE `movimientos_puntos` ADD COLUMN `resena_id` INT NULL',
    'SELECT 1'
);
PREPARE agregar_resena_id FROM @sql_resena_id;
EXECUTE agregar_resena_id;
DEALLOCATE PREPARE agregar_resena_id;

SET @existe_indice_resena = (
    SELECT COUNT(*)
    FROM (
        SELECT index_name,
               COUNT(*) AS columnas,
               SUM(column_name = 'resena_id') AS es_resena
        FROM information_schema.statistics
        WHERE table_schema = DATABASE()
          AND table_name = 'movimientos_puntos'
          AND non_unique = 0
          AND index_name <> 'PRIMARY'
        GROUP BY index_name
    ) AS indice
    WHERE indice.columnas = 1
      AND indice.es_resena = 1
);
SET @sql_indice_resena = IF(
    @existe_indice_resena = 0,
    'ALTER TABLE `movimientos_puntos` ADD UNIQUE INDEX `uq_movimientos_puntos_resena_id` (`resena_id`)',
    'SELECT 1'
);
PREPARE agregar_indice_resena FROM @sql_indice_resena;
EXECUTE agregar_indice_resena;
DEALLOCATE PREPARE agregar_indice_resena;
