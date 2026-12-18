// The app's one serverless function (Frankfurt). vercel.json rewrites every /api/… request here.
import { handle } from '../server/router.js';

export function GET(request) {
  return handle(request);
}

export function POST(request) {
  return handle(request);
}
