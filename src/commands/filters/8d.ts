import { defineFilterCommand, toggleFilterFor } from '../../lib/filterCommand.js';

export default defineFilterCommand({
    name: '8d',
    description: { content: 'on/off 8d filter', examples: ['8d'], usage: '8d' },
    aliases: ['3d'],
    user: [],
    missingPlayer: null,
    run: toggleFilterFor('8d'),
});
