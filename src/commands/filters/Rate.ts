import { defineFilterCommand, numericFilterFor } from '../../lib/filterCommand.js';
import { tr } from '../../lib/i18nContext.js';

export default defineFilterCommand({
    name: 'rate',
    description: {
        content: 'Changes the playback rate (speed and pitch)',
        usage: 'rate <0.5-5>',
        examples: ['rate 1.25'],
    },
    aliases: ['playbackrate'],
    args: true,
    // The live track is the target, so an idle player is not enough.
    requireCurrent: true,
    missingPlayer: ctx => tr(ctx, 'longtail:filters.nothingPlaying'),
    run: numericFilterFor('rate', {
        invalid: ctx => tr(ctx, 'longtail:filters.rateRange'),
        outOfRange: ctx => tr(ctx, 'longtail:filters.rateRange'),
        success: (rate, ctx) => tr(ctx, 'longtail:filters.rateSet', { rate }),
    }),
});
