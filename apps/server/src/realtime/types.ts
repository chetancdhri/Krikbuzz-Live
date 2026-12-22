export type OutEvent = { type: string; [k: string]: unknown };

/**
 * Messages carried on the Redis Pub/Sub channel between instances.
 *  - delivery:  everything caused by one ball, carrying its seq (ball,
 *               score_update, wicket_alert, innings_end, match_status…)
 *  - broadcast: events without a ball seq (chat, commentary, leaderboard…)
 */
export type BusMessage =
  | { kind: 'delivery'; matchId: string; seq: number; events: OutEvent[] }
  | { kind: 'broadcast'; matchId: string; event: OutEvent };

export const REALTIME_EVENTS = [
  'ball',
  'score_update',
  'commentary_update',
  'prediction_update',
  'leaderboard_update',
  'chat_message',
  'wicket_alert',
  'innings_end',
  'match_status',
  'milestone',
  'poll_update',
] as const;
