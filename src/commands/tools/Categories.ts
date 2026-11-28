import { BootstrapClient, Command, Context } from '../../core/index.js';
import { projectCommands } from '../../lib/CommandManager.js';
import { tr } from '../../lib/i18nContext.js';

export default class Categories extends Command {
    constructor(client: BootstrapClient) {
        super(client, {
            name: 'categories',
            description: {
                content: 'Lists all command categories',
                usage: 'categories',
                examples: ['categories'],
            },
            category: 'info',
            aliases: ['category'],
            cooldown: 3,
            args: false,
            player: { voice: false, dj: false, active: false, djPerm: null },
            permissions: {
                dev: false,
                client: ['SendMessages', 'ViewChannel', 'EmbedLinks'],
                user: [],
            },
            slashCommand: false,
            options: [],
        });
    }

    public async run(client: BootstrapClient, ctx: Context): Promise<unknown> {
        const lines = [...projectCommands(client.commands.values()).groups.entries()]
            .map(([category, commands]) => [category, commands.length] as const)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([category, count]) =>
                tr(ctx, `longtail:tools.${count === 1 ? 'categoryLineOne' : 'categoryLineMany'}`, {
                    category,
                    count,
                })
            );
        return await ctx.sendMessage({
            embeds: [
                client
                    .embed()
                    .setColor(client.color.main)
                    .setTitle(tr(ctx, 'longtail:tools.categoriesTitle'))
                    .setDescription(lines.join('\n') || tr(ctx, 'longtail:tools.noCategories')),
            ],
        });
    }
}
