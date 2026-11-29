import assert from 'node:assert/strict';
import test from 'node:test';

import config from '../dist/config.js';
import { getPlayLimits } from '../dist/lib/PlayLimits.js';
import { DEFAULTS } from '../dist/lib/SettingsSchema.js';
import { effectiveSettings, initialState } from '../dist/dashboard/state.js';

function makeClient() {
    return {
        config,
        db: {
            guilds: {
                settings: async () => ({}),
                autoplay: async () => null,
            },
        },
    };
}

test('reported maxqueue and searchtype defaults match the enforced ones', async () => {
    const client = makeClient();
    const limits = await getPlayLimits(client, 'g1');
    const settings = await effectiveSettings(client, 'g1');

    assert.equal(DEFAULTS.maxqueue, String(config.maxQueueSize));
    assert.equal(settings.maxqueue, String(config.maxQueueSize));
    assert.equal(String(limits.maxQueue), settings.maxqueue);

    assert.equal(DEFAULTS.searchtype, config.searchEngine);
    assert.equal(settings.searchtype, config.searchEngine);
});

test('the dashboard starts from the same defaults as an unset guild', () => {
    const settings = initialState('g1', null).settings;

    assert.equal(settings.maxqueue, String(config.maxQueueSize));
    assert.equal(settings.searchtype, config.searchEngine);
});
