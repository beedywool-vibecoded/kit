// BlackLight photo addresses: a photo file's address (dead once the person changes photo) becomes
// the stable one that follows them; anything else stays as it is
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stablePicture } from '../src/auth/users.ts';

test('a BlackLight photo file becomes the stable address of its person', () => {
    assert.equal(
        stablePicture(
            '9c2b9f7e-37b4-4fc0-9528-5f3788bf7f2c',
            'https://sso.example.com/api/uploads/profile-photos/a1b2.webp'
        ),
        'https://sso.example.com/api/users/9c2b9f7e-37b4-4fc0-9528-5f3788bf7f2c/photo'
    );
});

test('other pictures and empty ones are kept', () => {
    assert.equal(stablePicture('x', ''), '');
    assert.equal(
        stablePicture('x', 'https://sso.example.com/api/users/x/photo'),
        'https://sso.example.com/api/users/x/photo'
    );
    assert.equal(stablePicture('x', 'https://cdn.example.com/avatar.png'), 'https://cdn.example.com/avatar.png');
});
