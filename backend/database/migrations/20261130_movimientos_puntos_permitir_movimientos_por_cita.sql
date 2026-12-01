-- Una cita puede tener movimientos de acumulación y de canje.
-- Elimina índices únicos que incluyan cita_id pero no tipo, pues impiden
-- registrar más de una clase de movimiento para la misma cita.
-- No crea tablas ni elimina registros.

SET @indices_unicos_cita_sin_tipo = (
    SELECT GROUP_CONCAT(
        CONCAT('DROP INDEX `', REPLACE(indice.index_name, '`', '``'), '`')
        SEPARATOR ', '
    )
    FROM (
        SELECT index_name,
               SUM(column_name = 'cita_id') AS tiene_cita,
               SUM(column_name = 'tipo') AS tiene_tipo
        FROM information_schema.statistics
        WHERE table_schema = DATABASE()
          AND table_name = 'movimientos_puntos'
          AND non_unique = 0
          AND index_name <> 'PRIMARY'
        GROUP BY index_name
    ) AS indice
    WHERE indice.tiene_cita > 0
      AND indice.tiene_tipo = 0
);

SET @sql_quitar_unicidad_cita = IF(
    @indices_unicos_cita_sin_tipo IS NULL,
    'SELECT 1',
    CONCAT('ALTER TABLE `movimientos_puntos` ', @indices_unicos_cita_sin_tipo)
);

PREPARE quitar_unicidad_cita FROM @sql_quitar_unicidad_cita;
EXECUTE quitar_unicidad_cita;
DEALLOCATE PREPARE quitar_unicidad_cita;
