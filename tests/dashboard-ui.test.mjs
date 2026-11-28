import test from 'node:test';
import assert from 'node:assert/strict';

import { renderDashboard } from '../dist/dashboard/page.js';

const html = renderDashboard(true);

test('dashboard exposes a hidden disconnect control beside the listen control', () => {
    const disconnect = html.match(/<button[^>]*id="disconnect-btn"[^>]*>/);
    assert.ok(disconnect, 'disconnect button is rendered');
    assert.match(disconnect[0], /style="display:none"/);
    assert.match(disconnect[0], /aria-label="Disconnect dashboard audio"/);
    assert.ok(
        html.indexOf('id="listen-btn"') < html.indexOf('id="disconnect-btn"'),
        'disconnect sits after listen'
    );
});

test('disconnect is only shown while the browser tap is active', () => {
    assert.match(html, /disconnectButton\.style\.display = audio\.status === 'off' \? 'none' : ''/);
    assert.match(html, /disconnectButton\.addEventListener\('click', stopAudio\)/);
});

test('the disconnect icon is stroked instead of relying on fill', () => {
    assert.match(html, /\.ctrl\.disconnect-btn svg \{[^}]*fill: none;[^}]*stroke: currentColor;/s);
});

test('playlist detail exposes a shuffle-and-load control', () => {
    assert.match(html, /'Shuffle & load'/);
    assert.match(html, /shuffleLoad\.onclick = \(\) => queuePlaylist\(true\)/);
    assert.match(html, /shuffle,/);
});

test('dashboard repaints its rights from the state response, not the boot snapshot', () => {
    assert.match(html, /applyAccess\(state\.data\.permissions\)/);
    assert.match(html, /const source = permissions \|\| guild \|\| \{\}/);
    assert.match(
        html,
        /response\.status === 403 && path\.indexOf\('\/api\/state'\) !== 0\) void loadState\(\)/
    );
});

test('dashboard embeds copy for all supported locales', () => {
    assert.match(html, /window\.__DASHBOARD_COPY__/);
    assert.match(html, /"player\.title"/);
    for (const locale of [
        'en-US',
        'en-GB',
        'es-ES',
        'pt-BR',
        'fr',
        'de',
        'ru',
        'ja',
        'ko',
        'zh-CN',
        'zh-TW',
        'it',
        'tr',
        'pl',
        'nl',
        'id',
    ]) {
        assert.match(html, new RegExp(`"${locale}"`), `${locale} copy is embedded`);
    }
});
