// Stdin/stdout boundary to the existing event engine, inside the SQLite write lock.
import {readFileSync} from 'node:fs';
import {admitWalkIn, configure} from '../planner.mjs';
import {applyConfig, lateCheckIn, expireNoShows, releaseAdvance} from '../event.mjs';

const {action, state, day, now, input} = JSON.parse(readFileSync(0, 'utf8'));
try {
  let value;
  switch (action) {
    case 'walk-in': {
      const admission = admitWalkIn(state, {...input, day}, now);
      value = {registration: admission.state.registrations.at(-1), wait: admission.forecast.wait};
      break;
    }
    case 'release':
      releaseAdvance(state, day, input.windowStart, now);
      value = {windowStart: input.windowStart};
      break;
    case 'no-shows':
      value = {ids: expireNoShows(state, day, now).registrations.filter(
        (r, i) => r.status === 'no-show' && state.registrations[i].status === 'registered'
      ).map(r => r.id)};
      break;
    case 'late-check-in':
      value = {registration: lateCheckIn(state, input.id, now).registrations.find(r => r.id === input.id)};
      break;
    case 'settings':
      value = {config: applyConfig(state, configure(state.config, input)).config};
      break;
    default:
      throw Error('Unknown operation');
  }
  console.log(JSON.stringify({value}));
} catch (error) {
  console.log(JSON.stringify({error: error.message}));
}
