/**
 * OpenAPI 3.1 description of the KRIKBUZZ LIVE API, served at
 * /api/openapi.json and rendered by Swagger UI at /api/docs.
 * A contract test checks that every mounted route appears here.
 */
const json = (schema: object) => ({ 'application/json': { schema } });
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const ok = (description: string, schema: object) => ({ description, content: json(schema) });
const err = (description: string) => ({ description, content: json(ref('Error')) });
const id = { name: 'id', in: 'path', required: true, schema: { type: 'string', example: 'demo' } };
const auth = [{ bearer: [] }];

export const openapi = {
  openapi: '3.1.0',
  info: {
    title: 'KRIKBUZZ LIVE API',
    version: '1.0.0',
    description:
      'Real-time cricket match centre. REST for reads and actions; live balls over the native WebSocket `/ws?matchId=<id>&since=<seq>` (one JSON message per ball, `type: "ball"`, increasing integer `seq`; add `events=all` for every event type) or Socket.IO at `/socket.io`. A reconnecting client sends its last `seq` and receives every missed ball in order before live ones.',
  },
  servers: [{ url: '/' }],
  components: {
    securitySchemes: { bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    schemas: {
      Error: { type: 'object', properties: { error: { type: 'object', properties: { code: { type: 'string' }, message: { type: 'string' } } } } },
      User: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' }, email: { type: 'string' }, role: { type: 'string', enum: ['fan', 'admin'] } } },
      AuthResponse: { type: 'object', required: ['token', 'user'], properties: { token: { type: 'string' }, user: ref('User') } },
      Ball: {
        type: 'object',
        required: ['type', 'seq'],
        properties: {
          type: { const: 'ball' }, seq: { type: 'integer' }, matchId: { type: 'string' }, innings: { type: 'integer' },
          over: { type: 'integer', description: '0-based over index' }, ball: { type: 'integer' }, label: { type: 'string', example: '19.3' },
          runs: { type: 'integer' }, batRuns: { type: 'integer' }, extras: { type: 'integer' },
          extraType: { type: 'string', enum: ['NONE', 'WIDE', 'NO_BALL', 'BYE', 'LEG_BYE'] }, legalDelivery: { type: 'boolean' },
          wicket: { type: 'boolean' }, isBoundary: { type: 'boolean' }, isSix: { type: 'boolean' }, dismissalType: { type: ['string', 'null'] },
          strikerId: { type: 'string' }, nonStrikerId: { type: 'string' }, bowlerId: { type: 'string' },
          shotAngle: { type: ['integer', 'null'], description: 'Simulated tracking: degrees clockwise from straight (90 = off side)' },
          shotDistance: { type: ['integer', 'null'], description: '% of boundary distance; >100 cleared the rope' },
          score: { type: 'object', properties: { runs: { type: 'integer' }, wickets: { type: 'integer' }, legalBalls: { type: 'integer' }, overs: { type: 'string' } } },
          description: { type: 'string' }, commentary: { type: ['string', 'null'] }, commentarySource: { type: ['string', 'null'], enum: ['LLM', 'TEMPLATE', null] },
          timestamp: { type: 'string', format: 'date-time' },
        },
      },
      Moment: {
        type: 'object',
        properties: {
          seq: { type: 'integer' }, innings: { type: 'integer' }, label: { type: 'string' }, score: { type: 'string' },
          type: { type: 'string', enum: ['WICKET', 'FIFTY', 'HUNDRED', 'PARTNERSHIP', 'TEAM', 'HAT_TRICK', 'BIG_OVER', 'INNINGS_END'] },
          title: { type: 'string' }, text: { type: 'string' }, playerIds: { type: 'array', items: { type: 'string' } }, celebrate: { type: 'boolean' },
        },
      },
      Bucket: { type: 'string', enum: ['0-5', '6-10', '11+'] },
    },
  },
  paths: {
    '/api/health': { get: { tags: ['System'], summary: 'Health check', responses: { 200: ok('Always exactly {"status":"ok"}', { type: 'object', properties: { status: { const: 'ok' } } }) } } },
    '/api/auth/signup': {
      post: {
        tags: ['Auth'], summary: 'Create a fan account',
        requestBody: { required: true, content: json({ type: 'object', required: ['email', 'password', 'name'], properties: { email: { type: 'string', format: 'email' }, password: { type: 'string', minLength: 8 }, name: { type: 'string' } } }) },
        responses: { 201: ok('Signed up', ref('AuthResponse')), 400: err('Invalid input'), 409: err('Email already registered') },
      },
    },
    '/api/auth/login': {
      post: {
        tags: ['Auth'], summary: 'Log in',
        requestBody: { required: true, content: json({ type: 'object', required: ['email', 'password'], properties: { email: { type: 'string' }, password: { type: 'string' } } }) },
        responses: { 200: ok('Logged in', ref('AuthResponse')), 400: err('Invalid input'), 401: err('Wrong email or password') },
      },
    },
    '/api/auth/me': { get: { tags: ['Auth'], summary: 'Current user', security: auth, responses: { 200: ok('The signed-in user', { type: 'object', properties: { user: ref('User') } }), 401: err('Not signed in') } } },
    '/api/me/profile': { get: { tags: ['Fans'], summary: 'Fan profile: stats, badges, recent predictions', security: auth, responses: { 200: ok('Profile', { type: 'object' }), 401: err('Not signed in') } } },
    '/api/feed': { get: { tags: ['Matches'], summary: 'Latest updates and trending fan discussion for the home page', responses: { 200: ok('Feed', { type: 'object' }) } } },
    '/api/matches': { get: { tags: ['Matches'], summary: 'All matches (live, upcoming, completed)', responses: { 200: ok('Matches', { type: 'object', properties: { matches: { type: 'array', items: { type: 'object' } } } }) } } },
    '/api/matches/{id}': { get: { tags: ['Matches'], summary: 'Match detail: scoreboard, scorecard, summaries, reactions', parameters: [id], responses: { 200: ok('Match', { type: 'object' }), 404: err('No such match') } } },
    '/api/matches/{id}/balls': {
      get: {
        tags: ['Live'], summary: 'Every ball after `since`, ascending by seq',
        parameters: [id, { name: 'since', in: 'query', schema: { type: 'integer', default: 0 } }, { name: 'limit', in: 'query', schema: { type: 'integer', default: 1000, maximum: 1000 } }],
        responses: { 200: ok('Balls', { type: 'object', required: ['balls'], properties: { balls: { type: 'array', items: ref('Ball') }, lastSeq: { type: 'integer' }, hasMore: { type: 'boolean' } } }), 404: err('No such match') },
      },
    },
    '/api/matches/{id}/moments': { get: { tags: ['Live'], summary: 'Key moments derived from stored balls', parameters: [id], responses: { 200: ok('Moments', { type: 'object', properties: { moments: { type: 'array', items: ref('Moment') } } }) } } },
    '/api/matches/{id}/stats': { get: { tags: ['Live'], summary: 'Run breakdown and per-over series', parameters: [id], responses: { 200: ok('Stats', { type: 'object' }) } } },
    '/api/matches/{id}/leaderboard': {
      get: {
        tags: ['Predictions'], summary: 'Prediction leaderboard (points, then correct, then accuracy; ties by earliest first prediction)',
        parameters: [id, { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } }, { name: 'pageSize', in: 'query', schema: { type: 'integer', default: 20 } }, { name: 'scope', in: 'query', description: 'match (default) or all: every prediction across all matches', schema: { type: 'string', enum: ['match', 'all'], default: 'match' } }],
        responses: { 200: ok('Leaderboard', { type: 'object', properties: { leaderboard: { type: 'array', items: { type: 'object' } }, me: { type: ['object', 'null'] } } }) },
      },
    },
    '/api/matches/{id}/predictions': {
      get: { tags: ['Predictions'], summary: 'Prediction window, distribution and your predictions', parameters: [id], responses: { 200: ok('Overview', { type: 'object' }) } },
      post: {
        tags: ['Predictions'], summary: 'Predict the runs in an over (locks when the over starts)', security: auth, parameters: [id],
        requestBody: { required: true, content: json({ type: 'object', required: ['innings', 'over', 'bucket'], properties: { innings: { type: 'integer' }, over: { type: 'integer', description: '0-based, same as Ball.over' }, bucket: ref('Bucket') } }) },
        responses: { 201: ok('Stored', { type: 'object' }), 400: err('Invalid bucket or over'), 401: err('Not signed in'), 409: err('Already predicted, or the over has started') },
      },
    },
    '/api/matches/{id}/chat': {
      get: { tags: ['Chat'], summary: 'Recent approved messages', parameters: [id, { name: 'limit', in: 'query', schema: { type: 'integer' } }, { name: 'before', in: 'query', schema: { type: 'string', format: 'date-time' } }], responses: { 200: ok('Messages', { type: 'object' }) } },
      post: {
        tags: ['Chat'], summary: 'Post a message (moderated before broadcast; 5 per 10 s)', security: auth, parameters: [id],
        requestBody: { required: true, content: json({ type: 'object', required: ['text'], properties: { text: { type: 'string', maxLength: 280 } } }) },
        responses: { 201: ok('Posted', { type: 'object' }), 401: err('Not signed in'), 422: err('Blocked by moderation'), 429: err('Rate limited') },
      },
    },
    '/api/matches/{id}/poll': {
      get: { tags: ['Fan poll'], summary: 'Who-will-win poll results (and your vote when signed in)', parameters: [id], responses: { 200: ok('Poll', { type: 'object' }) } },
      post: {
        tags: ['Fan poll'], summary: 'Vote for a team (one vote per fan; can switch until the match ends)', security: auth, parameters: [id],
        requestBody: { required: true, content: json({ type: 'object', required: ['choice'], properties: { choice: { type: 'string', description: 'team id' } } }) },
        responses: { 200: ok('Updated poll', { type: 'object' }), 400: err('Not one of the two teams'), 401: err('Not signed in'), 409: err('Match is over') },
      },
    },
    '/api/matches/{id}/ask': {
      post: {
        tags: ['AI'], summary: 'Ask the match: answered only from stored data', parameters: [id],
        requestBody: { required: true, content: json({ type: 'object', required: ['question'], properties: { question: { type: 'string', example: 'Who is the top scorer?' } } }) },
        responses: { 200: ok('Answer', { type: 'object', required: ['answer'], properties: { answer: { type: 'string' }, supported: { type: 'boolean' }, source: { type: 'string' } } }) },
      },
    },
    '/api/matches/{id}/ask/suggestions': { get: { tags: ['AI'], summary: 'Suggested questions', parameters: [id], responses: { 200: ok('Suggestions', { type: 'object' }) } } },
    '/api/matches/{id}/simulate': {
      post: {
        tags: ['Admin'], summary: 'Control the simulator (admin only)', security: auth, parameters: [id],
        requestBody: { content: json({ type: 'object', properties: { action: { type: 'string', enum: ['start', 'stop', 'pause', 'resume', 'step', 'restart'], default: 'step' } } }) },
        responses: { 200: ok('Done', { type: 'object' }), 401: err('Not signed in'), 403: err('Not an admin') },
      },
    },
    ...Object.fromEntries(
      [
        ['overview', 'System health, connected fans, simulator status'],
        ['metrics', 'API and WebSocket metrics for this instance'],
        ['balls', 'Ball history'],
        ['predictions', 'All predictions'],
        ['moderation', 'Chat moderation events'],
        ['commentary-failures', 'AI commentary failures'],
        ['audit', 'Admin audit log'],
      ].map(([p, summary]) => [`/api/admin/${p}`, { get: { tags: ['Admin'], summary: `${summary} (admin only)`, security: auth, responses: { 200: ok('OK', { type: 'object' }), 401: err('Not signed in'), 403: err('Not an admin') } } }]),
    ),
  },
} as const;
