SELECT p.store_id, SUM(s.units) AS units_sold
FROM products AS p
JOIN sales AS s ON s.sku = p.sku AND s.store_id = p.store_id
GROUP BY p.store_id;
