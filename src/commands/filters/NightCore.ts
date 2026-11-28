import { defineFilterCommand, toggleFilterFor } from '../../lib/filterCommand.js';

export default defineFilterCommand({
    name: 'nightcore',
    description: {
        content: 'on/off nightcore filter',
        examples: ['nightcore'],
        usage: 'nightcore',
    },
    aliases: ['nc'],
    user: [],
    run: toggleFilterFor('nightcore'),
});
