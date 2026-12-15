SELECT c.id FROM customers AS c
JOIN orders AS o ON o.customer_id = c.id
WHERE o.status = 'open'
UNION ALL
SELECT c.id FROM customers AS c
JOIN orders AS o ON o.customer_id = c.id
WHERE o.amount >= 100;
