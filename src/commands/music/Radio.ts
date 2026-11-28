import { ApplicationCommandOptionType } from 'discord.js';
import { LoadType } from 'shoukaku';

import { defineMusicCommand } from '../../lib/musicCommand.js';
import { tr } from '../../lib/i18nContext.js';
import { rejectBlacklistedRequester } from '../../lib/SongBlacklist.js';

type RadioStation = {
    name?: string;
    url_resolved?: string;
    country?: string;
    tags?: string;
    codec?: string;
    bitrate?: number;
};

export default defineMusicCommand({
    name: 'radio',
    description: {
        content: 'Plays an internet radio station by name',
        usage: 'radio <station>',
        examples: ['radio lofi', 'radio jazz'],
    },
    aliases: ['radiostation'],
    args: true,
    cooldown: 5,
    defer: true,
    dj: false,
    active: false,
    requirePlayer: false,
    options: [
        {
            name: 'station',
            description: 'Station name or genre',
            type: ApplicationCommandOptionType.String,
            required: true,
        },
    ],
    run: async ({ client, ctx, player: existing, args }) => {
        const guild = ctx.guild;
        const author = ctx.author;
        if (!guild || !author) return;
        if (await rejectBlacklistedRequester(client, ctx)) return;
        const query = args.join(' ').trim();
        if (!query) {
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.red)
                        .setDescription(tr(ctx, 'longtail:music.radio.provideQuery')),
                ],
            });
        }
        const url = new URL('https://de1.api.radio-browser.info/json/stations/search');
        url.searchParams.set('name', query);
        url.searchParams.set('limit', '5');
        url.searchParams.set('hidebroken', 'true');
        url.searchParams.set('order', 'clickcount');
        url.searchParams.set('reverse', 'true');
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        let stations: RadioStation[] = [];
        try {
            const response = await fetch(url, { signal: controller.signal });
            if (response.ok) stations = (await response.json()) as RadioStation[];
        } catch (error) {
            client.logger.warn(`[radio] station lookup failed: ${error}`);
        } finally {
            clearTimeout(timer);
        }
        const station = stations.find(item => item.url_resolved?.startsWith('http'));
        if (!station?.url_resolved) {
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.red)
                        .setDescription(tr(ctx, 'longtail:music.radio.notFound', { query })),
                ],
            });
        }
        let player = existing;
        if (!player || player.isStale)
            player = await client.queue.create(guild, ctx.voiceChannel, ctx.channel);
        const res = await client.queue.search(station.url_resolved);
        if (!res || res.loadType !== LoadType.TRACK) {
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.red)
                        .setDescription(tr(ctx, 'longtail:music.radio.loadFailed')),
                ],
            });
        }
        const song = player.buildTrack(res.data, author);
        player.enqueue(song);
        await player.isPlaying();
        return await ctx.sendMessage({
            embeds: [
                client
                    .embed()
                    .setColor(client.color.main)
                    .setDescription(
                        tr(ctx, 'longtail:music.radio.playing', {
                            name: station.name ?? query,
                            country: station.country ? ` (${station.country})` : '',
                            codec: station.codec ?? tr(ctx, 'longtail:music.radio.codecFallback'),
                            bitrate: station.bitrate ? ` ${station.bitrate}kbps` : '',
                        })
                    ),
            ],
        });
    },
});
