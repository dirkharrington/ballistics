'use strict';

// Safety: pins wind drift DIRECTION from the engine through to the DOPE card click letters.
// windDirectionDeg is where the wind comes FROM relative to the line of fire (0 = headwind,
// 90 = from the shooter's right). Positive drift = bullet moves right. Wind from the right
// therefore gives negative drift, and the shooter dials R.

const { readFileSync } = require('fs');
const { resolve } = require('path');
const { simulate } = require('../app/physics/engine.ts');
const { initDopeCard, renderDopeCard } = require('../app/tools.js');

const BULLET = {
  id: '308-win-168gr', name: '.308 Win', caliber: '.308',
  bulletWeightGrams: 10.89, muzzleVelocityMps: 807, ballisticCoefficient: 0.475,
  bulletDiameterMm: 7.82, muzzleEnergyJoules: 3546,
};
const PARAMS = {
  zeroRangeMeters: 100, maxRangeMeters: 600, stepMeters: 100,
  windSpeedKph: 16, altitudeMeters: 0, temperatureC: 15,
};

const run = (windDirectionDeg, extra = {}) =>
  simulate(BULLET, { ...PARAMS, windDirectionDeg, ...extra });
const drifts = result => result.points.map(p => p.windDriftCm);
const lastDrift = result => drifts(result).at(-1);

describe('engine wind drift direction (positive = right)', () => {
  test('90° (from the right) pushes the bullet left', () => {
    const result = run(90);
    drifts(result).forEach(d => expect(d).toBeLessThanOrEqual(0));
    // Magnitude is the ADR 011 §6.3 reference (101.4 cm at 600 m, ±5%).
    expect(lastDrift(result)).toBeLessThan(-96);
    expect(lastDrift(result)).toBeGreaterThan(-107);
  });

  test('270° (from the left) pushes the bullet right', () => {
    const result = run(270);
    drifts(result).forEach(d => expect(d).toBeGreaterThanOrEqual(0));
    expect(lastDrift(result)).toBeGreaterThan(96);
    expect(lastDrift(result)).toBeLessThan(107);
  });

  test('90° and 270° are exact mirror images at every point', () => {
    const left = drifts(run(270));
    expect(drifts(run(90))).toEqual(left.map(d => 0 - d));
  });

  test.each([0, 180, 360])('%p° (head or tail wind) gives exactly +0 drift', deg => {
    drifts(run(deg)).forEach(d => expect(Object.is(d, 0)).toBe(true));
  });

  test.each([undefined, null])('direction %p defaults to 90° and drifts left', deg => {
    const result = run(deg);
    expect(lastDrift(result)).toBeLessThan(0);
    expect(drifts(result)).toEqual(drifts(run(90)));
  });

  test.each([45, 135])('%p° (from the right half) drifts left', deg => {
    expect(lastDrift(run(deg))).toBeLessThan(0);
  });

  test.each([225, 315])('%p° (from the left half) drifts right', deg => {
    expect(lastDrift(run(deg))).toBeGreaterThan(0);
  });

  test('zero wind speed gives exactly +0 drift', () => {
    drifts(run(90, { windSpeedKph: 0 })).forEach(d => expect(Object.is(d, 0)).toBe(true));
  });

  test('wind from the right opposes right-hand-twist spin drift', () => {
    const last = run(90, { twistRateInchesPerTurn: 10 }).points.at(-1);
    expect(last.spinDriftCm).toBeGreaterThan(0);
    expect(last.windDriftCm).toBeLessThan(0);
  });
});

describe('DOPE card wind clicks dial into the wind', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <div id="dopeDistanceRow"></div>
      <table id="dopeTable"></table>`;
    history.replaceState(null, '', '/?dopeDistances=[300,600]');
    initDopeCard();
  });

  const headers = () =>
    Array.from(document.querySelectorAll('#dopeTable thead tr:nth-child(2) th')).map(th => th.textContent);
  const column = name => {
    const idx = headers().indexOf(name);
    expect(idx).toBeGreaterThan(-1);
    return Array.from(document.querySelectorAll('#dopeTable tbody tr'))
      .map(tr => tr.querySelectorAll('td')[idx].textContent);
  };

  test('90° (from the right): dial R, drift shown negative', () => {
    renderDopeCard([run(90)], {});
    const clicks = column('Wind Clicks');
    expect(clicks).toHaveLength(2);
    clicks.forEach(c => expect(c).toMatch(/^[1-9]\d* R$/));
    column('Wind MOA').forEach(v => expect(Number(v)).toBeLessThan(0));
    column('Wind MRAD').forEach(v => expect(Number(v)).toBeLessThan(0));
  });

  test('270° (from the left): dial L, drift shown positive', () => {
    renderDopeCard([run(270)], {});
    const clicks = column('Wind Clicks');
    expect(clicks).toHaveLength(2);
    clicks.forEach(c => expect(c).toMatch(/^[1-9]\d* L$/));
    column('Wind MOA').forEach(v => expect(Number(v)).toBeGreaterThan(0));
    column('Wind MRAD').forEach(v => expect(Number(v)).toBeGreaterThan(0));
  });

  test.each([0, 180])('%p° (head or tail wind): no wind columns and no L or R clicks', deg => {
    renderDopeCard([run(deg)], {});
    expect(headers()).toEqual(['', 'MOA↑', 'MRAD↑', 'Elev Clicks']);
    expect(document.getElementById('dopeTable').textContent).not.toMatch(/\d [LR]/);
  });
});

describe('wind direction menu copy', () => {
  const html = readFileSync(resolve(__dirname, '../app/index.html'), 'utf-8');
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const label = value => doc.querySelector(`#windDir option[value="${value}"]`).textContent;

  test('E and W say which side the wind comes from', () => {
    expect(label(90)).toBe('E (from right)');
    expect(label(270)).toBe('W (from left)');
  });

  test('tooltip explains the convention and the push direction', () => {
    const tip = doc.getElementById('windDir').closest('.param-group').querySelector('span[title]');
    expect(tip.getAttribute('title')).toBe(
      'Direction wind is coming FROM, relative to your line of fire (N = headwind). '
      + '90° = E = full crosswind from your right, which pushes the bullet left.',
    );
  });
});
