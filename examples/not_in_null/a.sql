SELECT id FROM candidates
WHERE id NOT IN (SELECT candidate_id FROM blocked);
