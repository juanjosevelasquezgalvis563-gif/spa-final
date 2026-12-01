-- Permite que un mismo cliente publique varias reseñas,
-- manteniendo como máximo una reseña por cita.
-- Revisa duplicados de cita_id antes de ejecutar si la tabla ya contiene reseñas:
-- SELECT cita_id, COUNT(*) FROM resenas GROUP BY cita_id HAVING COUNT(*) > 1;

SET @indice_usuario_unico = (
    SELECT indice.index_name
    FROM (
        SELECT index_name,
               COUNT(*) AS columnas,
               SUM(column_name = 'usuario_id') AS es_usuario
        FROM information_schema.statistics
        WHERE table_schema = DATABASE()
          AND table_name = 'resenas'
          AND non_unique = 0
          AND index_name <> 'PRIMARY'
        GROUP BY index_name
    ) AS indice
    WHERE indice.columnas = 1
      AND indice.es_usuario = 1
    LIMIT 1
);

SET @sql_quitar_indice_usuario = IF(
    @indice_usuario_unico IS NULL,
    'SELECT 1',
    CONCAT('ALTER TABLE `resenas` DROP INDEX `', REPLACE(@indice_usuario_unico, '`', '``'), '`')
);
PREPARE quitar_indice_usuario FROM @sql_quitar_indice_usuario;
EXECUTE quitar_indice_usuario;
DEALLOCATE PREPARE quitar_indice_usuario;

SET @existe_indice_cita_unico = (
    SELECT COUNT(*)
    FROM (
        SELECT index_name,
               COUNT(*) AS columnas,
               SUM(column_name = 'cita_id') AS es_cita
        FROM information_schema.statistics
        WHERE table_schema = DATABASE()
          AND table_name = 'resenas'
          AND non_unique = 0
          AND index_name <> 'PRIMARY'
        GROUP BY index_name
    ) AS indice
    WHERE indice.columnas = 1
      AND indice.es_cita = 1
);

SET @sql_agregar_indice_cita = IF(
    @existe_indice_cita_unico = 0,
    'ALTER TABLE `resenas` ADD UNIQUE INDEX `uq_resenas_cita_id` (`cita_id`)',
    'SELECT 1'
);
PREPARE agregar_indice_cita FROM @sql_agregar_indice_cita;
EXECUTE agregar_indice_cita;
DEALLOCATE PREPARE agregar_indice_cita;
