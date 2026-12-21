/**
 * Demo seed (idempotent). Creates fictional franchise teams and players, the
 * live "demo" match, two completed matches (fully simulated with the real
 * engine), upcoming fixtures, demo fans, predictions, chat and the admin.
 *
 *   npm run seed            # safe to run repeatedly
 *   npm run seed -- --reset # wipe matches/users first
 */
import bcrypt from 'bcryptjs';
import { config } from '../src/config';
import { prisma } from '../src/lib/prisma';
import { redis } from '../src/lib/redis';
import { bus } from '../src/realtime/bus';
import { processSummary } from '../src/services/jobs';
import { stopQueues } from '../src/services/queue';
import { createMatch, recordNextBall } from '../src/services/simulator';
import { shotFor, shotRngFor } from '../src/cricket/generator';
import { ballToDelivery } from '../src/services/matchData';
import { ensureAdmin } from '../src/scripts/create-admin';

type P = [name: string, role: 'BAT' | 'BOWL' | 'AR' | 'WK', bowlingRank: number | null];

export const TEAMS: Array<{ id: string; name: string; shortName: string; color: string; players: P[] }> = [
  {
    id: 'mum', name: 'Mumbai Mavericks', shortName: 'MUM', color: '#35A7FF',
    players: [
      ['Aarav Mehta', 'BAT', null], ['Rohan Kulkarni', 'BAT', null], ['Ishaan Desai', 'BAT', null], ['Kabir Shetty', 'AR', 5],
      ['Dev Malhotra', 'WK', null], ['Arjun Rane', 'AR', 4], ['Vihaan Pillai', 'AR', 6], ['Sameer Khan', 'BOWL', 3],
      ['Tanmay Joshi', 'BOWL', 2], ['Nikhil Bhatt', 'BOWL', 1], ['Yash Gawde', 'BOWL', 7],
    ],
  },
  {
    id: 'che', name: 'Chennai Cyclones', shortName: 'CHE', color: '#FFC857',
    players: [
      ['Karthik Raman', 'BAT', null], ['Sai Venkatesh', 'BAT', null], ['Pranav Iyer', 'BAT', null], ['Harish Natarajan', 'AR', 5],
      ['Gautham Krishnan', 'WK', null], ['Vijay Subramani', 'AR', 4], ['Ashwin Raghav', 'AR', 3], ['Murali Selvam', 'BOWL', 2],
      ['Dinesh Kumaran', 'BOWL', 1], ['Bala Murugan', 'BOWL', 6], ['Senthil Arasu', 'BOWL', 7],
    ],
  },
  {
    id: 'blr', name: 'Bengaluru Blasters', shortName: 'BLR', color: '#FF5C7A',
    players: [
      ['Chirag Hegde', 'BAT', null], ['Aditya Rao', 'BAT', null], ['Manish Gowda', 'BAT', null], ['Sunil Prasad', 'AR', 5],
      ['Raghu Shenoy', 'WK', null], ['Kiran Bhat', 'AR', 4], ['Naveen Shastry', 'AR', 6], ['Prasanna Achar', 'BOWL', 3],
      ['Deepak Nayak', 'BOWL', 2], ['Varun Kamath', 'BOWL', 1], ['Mohan Urs', 'BOWL', 7],
    ],
  },
  {
    id: 'kol', name: 'Kolkata Comets', shortName: 'KOL', color: '#A78BFA',
    players: [
      ['Sourav Basu', 'BAT', null], ['Arnab Ghosh', 'BAT', null], ['Rahul Sen', 'BAT', null], ['Subhro Dutta', 'AR', 5],
      ['Abhik Mitra', 'WK', null], ['Tanvir Hossain', 'AR', 4], ['Indranil Roy', 'AR', 6], ['Pritam Das', 'BOWL', 3],
      ['Sayan Paul', 'BOWL', 2], ['Debashis Pal', 'BOWL', 1], ['Ritwik Chatterjee', 'BOWL', 7],
    ],
  },
  {
    id: 'del', name: 'Delhi Dragons', shortName: 'DEL', color: '#00E5A8',
    players: [
      ['Kunal Arora', 'BAT', null], ['Siddharth Kapoor', 'BAT', null], ['Ayush Bedi', 'BAT', null], ['Harsh Chawla', 'AR', 5],
      ['Varun Sethi', 'WK', null], ['Mohit Bansal', 'AR', 4], ['Lakshay Grover', 'AR', 6], ['Raghav Ahuja', 'BOWL', 3],
      ['Pulkit Saini', 'BOWL', 2], ['Akash Dhillon', 'BOWL', 1], ['Navdeep Sandhu', 'BOWL', 7],
    ],
  },
  {
    id: 'hyd', name: 'Hyderabad Hawks', shortName: 'HYD', color: '#FB923C',
    players: [
      ['Anirudh Reddy', 'BAT', null], ['Srikar Varma', 'BAT', null], ['Tilak Naidu', 'BAT', null], ['Rayudu Charan', 'AR', 5],
      ['Bharath Goud', 'WK', null], ['Faizan Ali', 'AR', 4], ['Vamsi Krishna', 'AR', 6], ['Imran Siddiqui', 'BOWL', 3],
      ['Pavan Teja', 'BOWL', 2], ['Rakesh Yadav', 'BOWL', 1], ['Chaitanya Rao', 'BOWL', 7],
    ],
  },
];

const FANS = [
  ['Priya Sharma', 'priya@fans.krikbuzz.live'],
  ['Rahul Verma', 'rahul@fans.krikbuzz.live'],
  ['Ananya Iyer', 'ananya@fans.krikbuzz.live'],
  ['Zoya Qureshi', 'zoya@fans.krikbuzz.live'],
  ['Vikram Singh', 'vikram@fans.krikbuzz.live'],
  ['Meera Nair', 'meera@fans.krikbuzz.live'],
] as const;
export const DEMO_FAN_PASSWORD = 'FanPassword123';

const CHAT = [
  'What a start to the innings!',
  'That cover drive was pure class',
  'Bowlers need to tighten up here',
  'Field placements are spot on today',
  'This partnership is building nicely',
  'Big over coming, I can feel it',
  'Superb fielding in the deep!',
  'Required rate is climbing, pressure on now',
];

export async function seedTeams() {
  for (const t of TEAMS) {
    await prisma.team.upsert({ where: { id: t.id }, create: { id: t.id, name: t.name, shortName: t.shortName, color: t.color }, update: { name: t.name, shortName: t.shortName, color: t.color } });
    for (const [i, [name, role, rank]] of t.players.entries()) {
      const id = `${t.id}-${String(i + 1).padStart(2, '0')}`;
      await prisma.player.upsert({ where: { id }, create: { id, teamId: t.id, name, role, battingOrder: i + 1, bowlingRank: rank }, update: { name, role, battingOrder: i + 1, bowlingRank: rank } });
    }
  }
}

async function seedFans() {
  const hash = await bcrypt.hash(DEMO_FAN_PASSWORD, 10);
  const users = [];
  for (const [name, email] of FANS) {
    users.push(await prisma.user.upsert({ where: { email }, create: { email, name, passwordHash: hash, role: 'fan' }, update: {} }));
  }
  return users;
}

function rand(seed: number) {
  let a = seed >>> 0;
  return () => ((a = (a * 1664525 + 1013904223) >>> 0) / 4294967296);
}

async function simulateCompleted(id: string, home: string, away: string, daysAgo: number, venue: string, seed: number, fans: { id: string }[]) {
  if (await prisma.match.findUnique({ where: { id } })) return;
  const start = new Date(Date.now() - daysAgo * 86400000);
  await prisma.$transaction((tx) =>
    createMatch(tx, {
      id, title: `${TEAMS.find((t) => t.id === home)!.name} vs ${TEAMS.find((t) => t.id === away)!.name}`, venue,
      oversPerInnings: 20, homeTeamId: home, awayTeamId: away, battingFirstId: home, tossWinnerId: away, tossDecision: 'field',
      status: 'LIVE', simStatus: 'STOPPED', rngSeed: seed, startTime: start,
    }),
  );
  // fans predict every over before it is bowled
  const r = rand(seed);
  const buckets = ['0-5', '6-10', '11+'];
  for (const inn of [1, 2]) for (let over = 0; over < 20; over++) for (const f of fans) {
    if (r() < 0.55) await prisma.prediction.create({ data: { userId: f.id, matchId: id, innings: inn, over, bucket: buckets[Math.floor(r() * 3)], createdAt: start } });
  }
  let n = 0;
  while (await recordNextBall(id, { force: true, skipJobs: true, skipPublish: true })) n++;
  const balls = await prisma.ball.findMany({ where: { matchId: id }, select: { id: true, seq: true, description: true, createdAt: true } });
  await prisma.commentary.createMany({ data: balls.map((b) => ({ ballId: b.id, matchId: id, seq: b.seq, text: b.description, source: 'TEMPLATE' as const })), skipDuplicates: true });
  // spread timestamps across the match day so the history looks natural
  await prisma.$executeRaw`UPDATE "Ball" SET "createdAt" = ${start}::timestamp + (seq * interval '35 seconds') WHERE "matchId" = ${id}`;
  await prisma.match.update({ where: { id }, data: { completedAt: new Date(start.getTime() + n * 35000) } });
  for (const inn of await prisma.innings.findMany({ where: { matchId: id } })) await processSummary(inn.id);
  for (const [i, f] of fans.entries()) {
    await prisma.chatMessage.create({ data: { matchId: id, userId: f.id, text: CHAT[(i + seed) % CHAT.length], status: 'APPROVED', moderationSource: 'rules', createdAt: new Date(start.getTime() + i * 600000) } });
  }
  console.log(`  ${id}: ${n} deliveries simulated`);
}

async function seedUpcoming() {
  const fixtures: Array<[string, string, string, number, string]> = [
    ['m-blr-kol', 'blr', 'kol', 1, 'Garden City Stadium, Bengaluru'],
    ['m-del-mum', 'del', 'mum', 2, 'Yamuna Park Ground, Delhi'],
    ['m-hyd-che', 'hyd', 'che', 3, 'Deccan Arena, Hyderabad'],
  ];
  for (const [id, h, a, days, venue] of fixtures) {
    if (await prisma.match.findUnique({ where: { id } })) continue;
    await prisma.$transaction((tx) =>
      createMatch(tx, {
        id, title: `${TEAMS.find((t) => t.id === h)!.name} vs ${TEAMS.find((t) => t.id === a)!.name}`, venue,
        oversPerInnings: 20, homeTeamId: h, awayTeamId: a, battingFirstId: h, tossWinnerId: h,
        status: 'UPCOMING', simStatus: 'STOPPED', rngSeed: days * 7, startTime: new Date(Date.now() + days * 86400000 + 4 * 3600000),
      }),
    );
  }
}

async function seedDemo(fans: { id: string }[]) {
  const existing = await prisma.match.findUnique({ where: { id: config.demoMatchId } });
  if (existing) return console.log(`  demo exists (edition ${existing.edition}, seq ${existing.lastSeq})`);
  await prisma.$transaction((tx) =>
    createMatch(tx, {
      id: config.demoMatchId, title: 'Mumbai Mavericks vs Chennai Cyclones', venue: 'Marine Drive Oval, Mumbai',
      oversPerInnings: config.MATCH_OVERS, homeTeamId: 'mum', awayTeamId: 'che', battingFirstId: 'mum', tossWinnerId: 'mum', tossDecision: 'bat',
      status: 'LIVE', simStatus: config.SIM_AUTOSTART ? 'RUNNING' : 'STOPPED', isDemo: true, rngSeed: 20261221, startTime: new Date(),
    }),
  );
  for (const [i, f] of fans.slice(0, 4).entries()) {
    await prisma.chatMessage.create({ data: { matchId: config.demoMatchId, userId: f.id, text: CHAT[i], status: 'APPROVED', moderationSource: 'rules' } });
  }
  console.log('  demo match created (LIVE)');
}

export async function seed({ reset = false } = {}) {
  if (reset) {
    await prisma.match.deleteMany({});
    await prisma.user.deleteMany({});
    console.log('  reset: matches and users removed');
  }
  await seedTeams();
  const fans = await seedFans();
  const admin = await ensureAdmin();
  if (admin) console.log(`  admin: ${admin.email}`);
  await simulateCompleted('m-blr-hyd', 'blr', 'hyd', 2, 'Garden City Stadium, Bengaluru', 4242, fans);
  await simulateCompleted('m-kol-del', 'kol', 'del', 4, 'Eden Riverside, Kolkata', 9001, fans);
  await seedUpcoming();
  await seedDemo(fans);
  await backfillShots();
}

/**
 * Balls recorded before shot tracking existed get the same deterministic
 * tracking data a new ball would (same random stream, same outcome rules).
 * Only balls the batter hit are considered, so this is cheap once done.
 */
export async function backfillShots() {
  const matches = await prisma.match.findMany({ select: { id: true, rngSeed: true } });
  let n = 0;
  for (const m of matches) {
    const balls = await prisma.ball.findMany({
      where: { matchId: m.id, shotAngle: null, OR: [{ batRuns: { gt: 0 } }, { dismissalType: { in: ['CAUGHT', 'RUN_OUT'] } }] },
    });
    for (const b of balls) {
      const shot = shotFor(ballToDelivery(b), shotRngFor(m.rngSeed, b.seq));
      if (shot.shotAngle == null) continue;
      await prisma.ball.update({ where: { id: b.id }, data: shot });
      n++;
    }
  }
  if (n) console.log(`  shot tracking backfilled for ${n} deliveries`);
}

if (require.main === module) {
  console.log('Seeding KRIKBUZZ LIVE…');
  seed({ reset: process.argv.includes('--reset') })
    .then(() => console.log('Seed complete.'))
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    })
    .finally(async () => {
      await stopQueues();
      await bus.stop();
      await redis.quit();
      await prisma.$disconnect();
    });
}
