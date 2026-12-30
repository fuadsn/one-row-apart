/**
 * Iterate over nonempty subsets, by size then lexicographic order.
 * @param {number} size Number of indices (1–2000).
 * @returns {IterableIterator<number[]>}
 */
export function candidateSubsets(size) {
  if (!Number.isInteger(size) || size < 1 || size > 2000) {
    throw new RangeError("size must be an integer from 1 to 2000");
  }
  return subsets(size);
}

function* subsets(size) {
  for (let width = 1; width <= size; width++) {
    const indices = Array.from({ length: width }, (_, i) => i);
    while (true) {
      yield indices.slice();

      // Advance the rightmost index that can move, then reset its suffix.
      let pivot = width - 1;
      while (pivot >= 0 && indices[pivot] === size - width + pivot) pivot--;
      if (pivot < 0) break;

      indices[pivot]++;
      for (let i = pivot + 1; i < width; i++) {
        indices[i] = indices[i - 1] + 1;
      }
    }
  }
}

/**
 * Find the first matching nonempty subset, by size then lexicographic order.
 * @param {number} size Number of indices (1–2000).
 * @param {number} maxTrials Maximum predicate calls (1–128).
 * @param {(indices: number[]) => boolean | Promise<boolean>} test
 * @returns {Promise<number[] | null>}
 */
export async function searchChanges(size, maxTrials, test) {
  const candidates = candidateSubsets(size);
  if (!Number.isInteger(maxTrials) || maxTrials < 1 || maxTrials > 128) {
    throw new RangeError("maxTrials must be an integer from 1 to 128");
  }

  let remaining = maxTrials;
  for (const indices of candidates) {
    if (await test(indices.slice())) return indices;
    if (--remaining === 0) return null;
  }
  return null;
}
