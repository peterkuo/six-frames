import test from 'node:test';
import assert from 'node:assert/strict';
import E from '../engine.js';

test('deterministic roll picks 3 distinct missions and 6 frames', () => {
  const s1 = E.createInitialState({ seed: '2027-01-01' });
  const s2 = E.createInitialState({ seed: '2027-01-01' });
  assert.equal(s1.framesLeft, 6);
  assert.equal(s1.missions.length, 3);
  assert.deepEqual(s1.missions.map((m) => m.id), s2.missions.map((m) => m.id));
});

test('framing a mission target scores mission bonus and develops after 6 shots', () => {
  const s = E.createInitialState({ seed: 'mission-test' });
  const targetId = s.missions[0].id;
  const actor = s.actors.find((a) => a.id === targetId);
  actor.x = 240;
  actor.y = 150;
  if (actor.id === 'lantern') actor.lit = true;
  E.moveViewfinder(s, 240, 150);
  const shot1 = E.snap(s);
  assert.ok(shot1);
  assert.equal(shot1.missionHit, targetId);
  assert.equal(s.missions[0].done, true);
  assert.equal(s.framesLeft, 5);

  for (let i = 0; i < 5; i++) {
    s.windCooldown = 0;
    E.snap(s);
  }
  assert.equal(s.framesLeft, 0);
  assert.equal(s.status, 'developed');
  assert.equal(s.shots.length, 6);
});
