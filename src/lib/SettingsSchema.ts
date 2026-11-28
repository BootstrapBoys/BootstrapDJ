import config from '../config.js';
import { DEFAULT_LANGUAGE } from './i18n.js';

export const AUTOPLAY_FIELDS = new Set(['autoplaysource', 'autoplayseeds', 'autoplayreset']);

/**
 * Per-guild defaults as `/settings` and the dashboard report them. `searchtype`
 * and `maxqueue` mirror the process-wide fallbacks the enforcers use
 * (`config.searchEngine` in SearchEngine.ts, `config.maxQueueSize` in
 * PlayLimits.ts); hardcoding them here advertised 200 songs and `dzsearch`
 * while the bot capped at `MAX_QUEUE_SIZE` and searched YouTube.
 */
export const DEFAULTS: Record<string, string> = {
    defaultvolume: '100',
    defaultautoplay: 'false',
    defaultrepeat: 'off',
    defaultshuffle: 'false',
    searchtype: config.searchEngine,
    language: DEFAULT_LANGUAGE,
    maxqueue: String(config.maxQueueSize),
    maxuserqueue: '50',
    voteskip: 'true',
    voteskippercent: '50',
    announce: 'true',
    ephemeral: 'true',
    deleteafter: '10',
    commandchannel: '',
    voicechannel: '',
    announcechannel: '',
    disabledcommands: '',
    autoplaysource: '',
    autoplayseeds: '',
    maxtracklength: '0',
    mintracklength: '0',
    maxusertracks: '0',
    maxusertrackslength: '0',
    maxplaylisttracks: '0',
    maxplaylistlength: '0',
    autocorrect: 'false',
    volumeautomatic: 'false',
    loudnesstarget: '-16',
    locked: 'false',
    allowthreads: 'true',
    audiotapallowall: 'true',
    audiotaproles: '',
    dashboardvoicechannel: '',
    dashboardvoicepriority: 'true',
    timeoutlisteners: '5',
    timeoutpause: '0',
    timeoutplaying: '0',
    timeoutconfirmation: '0',
};

export function isKnownSetting(key: string): key is keyof typeof DEFAULTS {
    return Object.prototype.hasOwnProperty.call(DEFAULTS, key) || AUTOPLAY_FIELDS.has(key);
}
