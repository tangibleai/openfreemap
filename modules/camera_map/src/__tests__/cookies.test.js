const { COOKIE_MAX_AGE, readCookie, cookieAssignment } = require('../cookies');

// The cookie policy lives here rather than being asserted once per cookie in
// memory.test.js and mapView.test.js: those two suites own their payload
// codec, this one owns the jar and the attributes both of them write.

describe('readCookie', () => {
  test('picks one cookie out of a full jar, still encoded', () => {
    expect(readCookie('a=1; target=hello%2Cthere; b=2', 'target')).toBe('hello%2Cthere');
  });

  test('matches only a whole name, never a suffix of a longer one', () => {
    expect(readCookie('not_target=wrong; target=right', 'target')).toBe('right');
    expect(readCookie('targetx=wrong', 'target')).toBeNull();
  });

  test('returns null for an absent cookie or an empty/missing jar', () => {
    expect(readCookie('a=1', 'target')).toBeNull();
    expect(readCookie('', 'target')).toBeNull();
    expect(readCookie(undefined, 'target')).toBeNull();
  });

  test('a name with regex metacharacters is matched literally', () => {
    expect(readCookie('a.b=1', 'a.b')).toBe('1');
    expect(readCookie('axb=1', 'a.b')).toBeNull();
  });
});

describe('cookieAssignment', () => {
  test('is scoped, same-site, and long-lived', () => {
    const assignment = cookieAssignment('name', 'value');
    expect(assignment.startsWith('name=value;')).toBe(true);
    expect(assignment).toContain('path=/');
    expect(assignment).toContain('SameSite=Lax');
    expect(assignment).toContain(`max-age=${COOKIE_MAX_AGE}`);
    expect(COOKIE_MAX_AGE).toBe(31536000); // one year
  });

  // A Secure cookie is dropped outright over plain http, which made saved
  // state look like it saved and then vanished on reload against a dev VM
  // reached by IP. On by default; the caller passes its own protocol.
  test('carries Secure by default and omits it on request', () => {
    expect(cookieAssignment('name', 'value')).toContain('Secure');
    expect(cookieAssignment('name', 'value', { secure: false })).not.toContain('Secure');
  });

  test('round-trips through readCookie', () => {
    const assignment = cookieAssignment('name', encodeURIComponent('a,b'));
    expect(readCookie(assignment.split(';')[0], 'name')).toBe('a%2Cb');
  });
});
