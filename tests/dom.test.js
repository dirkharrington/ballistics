'use strict';

const { requireEl, optionalEl } = require('../app/dom.js');

describe('app/dom.js', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="present"></div>';
  });

  test('requireEl returns the element when it exists', () => {
    expect(requireEl('present')).toBe(document.getElementById('present'));
  });

  test('requireEl throws the exact missing-element message', () => {
    expect(() => requireEl('dopeTable')).toThrow(new Error('Required element #dopeTable is missing from the page'));
  });

  test('optionalEl returns null for a missing ID and the element otherwise', () => {
    expect(optionalEl('absent')).toBeNull();
    expect(optionalEl('present')).toBe(document.getElementById('present'));
  });
});
