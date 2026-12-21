// The gate's state, in memory only: a restart forgets the running computes and the kept
// results, which costs one more compute of each.

export const computeGate = new ComputeGate()
