DELETE FROM "Document" WHERE id NOT IN (SELECT MIN(id) FROM "Document" GROUP BY name);
