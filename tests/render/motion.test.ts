import { expect, test } from 'vitest';
import type { Rig } from '../../app/render/camera.ts';
import type { UberUniforms } from '../../app/render/material.ts';
import { Motion } from '../../app/render/motion.ts';

const start = (reduced = false) => {
  const u = { uPop: { value: { set() {}, y: 0 } }, uStage: { value: 8 } } as unknown as UberUniforms,
    rig = { pose: { az: 0, el: 20, radius: 10, target: [0, 0, 0] }, step: () => false, walk: null } as unknown as Rig,
    motion = new Motion(u, reduced, () => {});
  const run = (ms: number) => {
    let moving = false;
    for (let t = 0; t < ms; t += 20) moving = motion.step(20, rig);
    return moving;
  };
  return { motion, rig, run };
};

test('the turntable goes on until it is stopped, or comes gently to rest after its time', () => {
  const { motion, rig, run } = start();
  motion.turn(true);
  expect(run(60_000)).toBe(true);
  expect(rig.pose.az).toBeCloseTo(360, 0);
  motion.turn(false);
  expect(run(100)).toBe(false);

  rig.pose.az = 0;
  motion.turn(true, 20_000);
  expect(run(18_000)).toBe(true);
  expect(rig.pose.az).toBeCloseTo(108, 0);
  const steps: number[] = [];
  for (let i = 0; i < 150; i++) {
    const before = rig.pose.az;
    motion.step(20, rig);
    steps.push(rig.pose.az - before);
  }
  expect(motion.turning).toBe(false);
  expect(steps.at(-1)).toBe(0);
  // no jerk at the end
  expect(Math.max(...steps.slice(1).map((v, i) => Math.abs(v - steps[i])))).toBeLessThan(0.01);
});

test('it says when nothing but the turntable moves', () => {
  const { motion, run } = start();
  run(20);
  expect(motion.onlyTurned).toBe(false);
  motion.turn(true);
  run(20);
  expect(motion.onlyTurned).toBe(true);
  motion.pop(2);
  run(20);
  expect(motion.onlyTurned).toBe(false);
  run(1000);
  expect(motion.onlyTurned).toBe(true);
});

test('with less motion nothing turns', () => {
  const { motion, run } = start(true);
  motion.turn(true, 5000);
  expect(run(40)).toBe(false);
});
