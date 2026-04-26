import {
  scoreAccount,
  SCORING_MODEL_VERSION,
  type BotScore,
  type ReviewDecision,
  type XAccountSnapshot,
} from '@xray/scoring';
import type { XRayStorage } from '@xray/storage';

export interface RefreshResult {
  accounts: XAccountSnapshot[];
  scores: Map<string, BotScore>;
  decisions: Map<string, ReviewDecision>;
  rescored: number;
  droppedStaleScores: number;
}

export async function refreshFromStorage(
  storage: XRayStorage,
  now: Date = new Date(),
): Promise<RefreshResult> {
  const [accounts, allScores, allDecisions] = await Promise.all([
    storage.accounts.list(),
    storage.scores.list(),
    storage.decisions.list(),
  ]);

  const decisionsMap = new Map(allDecisions.map((d) => [d.userId, d]));

  const droppedStaleScores = await storage.scores.deleteOtherThanVersion(SCORING_MODEL_VERSION);

  const validScores = allScores.filter((s) => s.modelVersion === SCORING_MODEL_VERSION);
  const validIds = new Set(validScores.map((s) => s.userId));

  const newScores: BotScore[] = [];
  for (const account of accounts) {
    if (!validIds.has(account.id)) {
      newScores.push(scoreAccount(account, decisionsMap.get(account.id), { now }));
    }
  }

  if (newScores.length > 0) {
    await storage.scores.putMany(newScores);
    await storage.audit.log({
      type: 'rescore',
      occurredAt: now.toISOString(),
      payload: {
        rescored: newScores.length,
        droppedStaleVersion: droppedStaleScores,
        modelVersion: SCORING_MODEL_VERSION,
      },
    });
  }

  const scoresMap = new Map<string, BotScore>([
    ...validScores.map((s) => [s.userId, s] as const),
    ...newScores.map((s) => [s.userId, s] as const),
  ]);

  return {
    accounts,
    scores: scoresMap,
    decisions: decisionsMap,
    rescored: newScores.length,
    droppedStaleScores,
  };
}
