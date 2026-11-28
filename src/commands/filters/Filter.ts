import { ApplicationCommandOptionType } from 'discord.js';
import type { ApplicationCommandOption } from 'discord.js';

import { BootstrapClient, Command, Context } from '../../core/index.js';
import { runGatedCommand } from '../../lib/CommandGate.js';
import { FILTER_SPECS, filterById } from '../../lib/filterSpecs.js';
import { tr } from '../../lib/i18nContext.js';

/**
 * The subcommand surface is projected from the shared filter table: every
 * toggle is a bare subcommand, every value filter carries the generic value
 * option. Each filter command still enforces its own bounds.
 */
function commandOptions(): ApplicationCommandOption[] {
    return FILTER_SPECS.map((spec): ApplicationCommandOption => {
        const description = `Apply ${spec.id}`;
        if (spec.kind !== 'value') {
            return {
                name: spec.id,
                description,
                type: ApplicationCommandOptionType.Subcommand,
            };
        }
        return {
            name: spec.id,
            description: `${description} with a value`,
            type: ApplicationCommandOptionType.Subcommand,
            options: [
                {
                    name: 'value',
                    description: 'Effect value',
                    type: ApplicationCommandOptionType.Number,
                    required: true,
                },
            ],
        };
    });
}

export default class Filter extends Command {
    constructor(client: BootstrapClient) {
        super(client, {
            name: 'filter',
            description: {
                content: 'Apply or clear audio filters',
                usage: 'filter <effect> [value]',
                examples: ['filter bassboost', 'filter speed 1.2'],
            },
            category: 'filters',
            aliases: ['filterset'],
            cooldown: 3,
            args: false,
            player: { voice: true, dj: true, active: true, djPerm: null },
            permissions: {
                dev: false,
                client: ['SendMessages', 'ViewChannel', 'EmbedLinks'],
                user: ['ManageGuild'],
            },
            slashCommand: true,
            options: commandOptions(),
        });
    }

    public async run(client: BootstrapClient, ctx: Context, args: string[]): Promise<unknown> {
        const effect = (
            ctx.isInteraction && ctx.interaction ? ctx.interaction.options.data[0]?.name : args[0]
        )?.toLowerCase();
        if (!effect) {
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.red)
                        .setDescription(tr(ctx, 'longtail:filters.chooseEffect')),
                ],
            });
        }
        const route = filterById(effect);
        const command = route ? client.commands.get(route.command ?? route.id) : null;
        if (!command) {
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.red)
                        .setDescription(
                            tr(ctx, 'longtail:filters.unknownFilter', { filter: effect })
                        ),
                ],
            });
        }
        const value =
            ctx.isInteraction && ctx.interaction
                ? ctx.interaction.options.data[0]?.options?.[0]?.value
                : args[1];
        return await runGatedCommand(
            client,
            command,
            ctx,
            value === undefined ? [] : [String(value)]
        );
    }
}
