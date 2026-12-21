import { Router } from 'express';
import { unauthorized } from '../lib/errors';
import { asyncHandler, requireAuth } from '../middleware';
import { getProfile } from '../services/profile';

const router = Router();

/** The signed-in fan's profile: stats, badges and recent predictions. */
router.get(
  '/profile',
  requireAuth,
  asyncHandler(async (req, res) => {
    const profile = await getProfile(req.user!.id);
    if (!profile) throw unauthorized('Account no longer exists');
    res.json(profile);
  }),
);

export default router;
