import type { Ballot, Candidate, GameSelection, VoteMethod } from './game-selection.js';

export interface CandidateResult {
  candidateId: string;
  score: number;
  /** Competition ranking: tied candidates share a rank (1, 1, 3). */
  rank: number;
  tied: boolean;
}

export interface VoteTally {
  method: VoteMethod;
  ballotCount: number;
  /** Best first; ties keep the order candidates were added. */
  results: CandidateResult[];
  /** Every candidate with the top score; empty when nothing scored. */
  winnerCandidateIds: string[];
}

/** One strategy per vote method (architecture §5.2). Ranked and scored arrive in Phase 2. */
interface VoteTallyStrategy {
  method: VoteMethod;
  score(ballots: readonly Ballot[], candidate: Readonly<Candidate>): number;
}

const approval: VoteTallyStrategy = {
  method: 'approval',
  score: (ballots, candidate) =>
    ballots.filter((b) => b.approvedCandidateIds.includes(candidate.id)).length,
};

const STRATEGIES: Record<VoteMethod, VoteTallyStrategy> = { approval };

export function tallyVotes(selection: GameSelection): VoteTally | null {
  const method = selection.voteMethod;
  if (!method) return null;
  const strategy = STRATEGIES[method];
  const ballots = selection.ballots.filter((b) => b.method === method);
  const scored = selection.candidates
    .map((c) => ({ candidateId: c.id, score: strategy.score(ballots, c) }))
    .sort((a, b) => b.score - a.score); // stable: ties stay in the order added

  const results = scored.map((r) => ({
    ...r,
    rank: scored.findIndex((s) => s.score === r.score) + 1,
    tied: scored.filter((s) => s.score === r.score).length > 1,
  }));
  const top = results[0]?.score ?? 0;
  return {
    method,
    ballotCount: ballots.length,
    results,
    winnerCandidateIds:
      top > 0 ? results.filter((r) => r.score === top).map((r) => r.candidateId) : [],
  };
}
