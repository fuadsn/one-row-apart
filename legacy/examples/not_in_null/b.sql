SELECT c.id FROM candidates AS c
WHERE NOT EXISTS (SELECT 1 FROM blocked AS b WHERE b.candidate_id = c.id);
