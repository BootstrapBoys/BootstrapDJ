import { defineFilterCommand, toggleFilterFor } from '../../lib/filterCommand.js';

export default defineFilterCommand({
    name: 'rotation',
    description: { content: 'on/off rotation filter', examples: ['rotation'], usage: 'rotation' },
    aliases: ['rt'],
    run: toggleFilterFor('rotation'),
});
