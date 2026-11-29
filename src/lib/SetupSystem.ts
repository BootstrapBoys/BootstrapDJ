import {
    ActionRowBuilder,
    AttachmentBuilder,
    BaseGuildTextChannel,
    ButtonBuilder,
    ButtonInteraction,
    ColorResolvable,
    EmbedBuilder,
    Guild,
    Message,
    StringSelectMenuInteraction,
} from 'discord.js';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { LoadType } from 'shoukaku';

import type { Song } from '../core/Dispatcher.js';
import { BootstrapClient, Dispatcher } from '../core/index.js';
import { getButtons } from './Buttons.js';
import { blacklistRefusal } from './SongBlacklist.js';
import { checkTrack, getPlayLimits } from './PlayLimits.js';
import { queuePlayTracks, resolvePlayTracks } from './PlayRequest.js';
import { deleteAfterSeconds } from './ResponseMode.js';
import { translate } from './i18n.js';

/** Shipped with the repo; resolved from this module, so cwd and pm2 do not matter. */
const LIVE_BADGE_PATH = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../assets/live.png'
);
const TWO_WEEKS_MS = 14 * 24 * 60 * 60 * 1000;
const MOCK_PURGE_PASSES = 10;

let badgeMissingLogged = false;

type SetupInteraction = ButtonInteraction<'cached'> | StringSelectMenuInteraction<'cached'>;

function copy(
    language: string,
    key: string,
    variables: Record<string, string | number> = {}
): string {
    return translate(`longtail:events.setup.${key}`, language, variables);
}

/** Resolve the guild language once for a setup render or request. */
async function guildLanguage(client: BootstrapClient, guildId: string): Promise<string> {
    const settings = await client.db.guilds
        .settings(guildId)
        .catch(() => ({}) as Record<string, string>);
    return settings.language ?? client.config.defaultLanguage;
}

interface MockPayload {
    embeds: EmbedBuilder[];
    files?: AttachmentBuilder[];
    attachments?: [];
    components?: ActionRowBuilder<ButtonBuilder>[];
}

/** The listener app owns this state; the database stays the single source. */
async function listeningActive(client: BootstrapClient, guildId: string): Promise<boolean> {
    const state = await client.db.voice.get(guildId);
    return state?.enabled === true;
}

/** Prefer a guild emoji URL, then the bundled PNG, for the LIVE badge. */
function withLiveBadge(client: BootstrapClient, embed: EmbedBuilder): MockPayload {
    if (client.config.earlLiveBadgeUrl) {
        return { embeds: [embed.setThumbnail(client.config.earlLiveBadgeUrl)] };
    }
    if (!existsSync(LIVE_BADGE_PATH)) {
        // The badge ships with the repo, so a miss is a packaging error, not a
        // runtime choice: say it once instead of dropping the badge silently.
        if (!badgeMissingLogged) {
            badgeMissingLogged = true;
            client.logger.warn(
                `[setup] LIVE badge asset is missing at ${LIVE_BADGE_PATH}; the badge will not render`
            );
        }
        return { embeds: [embed] };
    }
    return {
        embeds: [embed.setThumbnail('attachment://earl-live.png')],
        files: [new AttachmentBuilder(LIVE_BADGE_PATH, { name: 'earl-live.png' })],
        attachments: [],
    };
}

function mockComponents(hasCurrent: boolean): ActionRowBuilder<ButtonBuilder>[] {
    return getButtons().map(row => {
        for (const control of row.components) control.setDisabled(!hasCurrent);
        return row;
    });
}

function sourceIcon(client: BootstrapClient, sourceName: string): string | undefined {
    return client.config.icons[sourceName] ?? client.user?.displayAvatarURL({ extension: 'png' });
}

function nowPlayingEmbed(
    client: BootstrapClient,
    track: Song,
    variant: 'mock' | 'request',
    language: string
): EmbedBuilder {
    const requestedBy = track.info.requester;
    const author = track.info.author?.trim();
    const variables = {
        title: track.info.title,
        uri: String(track.info.uri),
        duration: client.utils.formatTime(track.info.length),
        // Autoplay picks are built with the bot as requester; naming the bot
        // reads as a bug, so label the pick as autoplay instead.
        requester: track.autoplay
            ? translate('commands:core.autoplay', language)
            : String(requestedBy),
        author: author ?? '',
    };
    const artwork =
        track.info.artworkUrl ?? (variant === 'request' ? client.config.links.img : null);
    return client
        .embed()
        .setAuthor({
            name: copy(language, 'nowPlayingAuthor'),
            iconURL: sourceIcon(client, track.info.sourceName),
        })
        .setColor(client.color.main)
        .setDescription(
            // The two templates are the same sentence with and without the
            // artist, so use the with-artist one only when there is an artist.
            copy(language, author ? 'nowPlayingRequest' : 'nowPlayingMock', variables)
        )
        .setImage(artwork);
}

function idleEmbed(client: BootstrapClient, language: string): EmbedBuilder {
    return client
        .embed()
        .setColor(client.color.main)
        .setAuthor({
            name: client.user?.username ?? 'BootstrapDJ',
            iconURL: client.user?.displayAvatarURL({ extension: 'png' }),
        })
        .setDescription(copy(language, 'nothingPlaying'))
        .setImage(client.config.links.img);
}

function expire(client: BootstrapClient, message: Message): void {
    const seconds = client.config.deleteAfter;
    if (!seconds || seconds <= 0) return;
    const timer = setTimeout(() => {
        void message.delete().catch(() => {});
    }, seconds * 1000);
    timer.unref();
}

async function sendTransient(
    client: BootstrapClient,
    channel: BaseGuildTextChannel,
    description: string,
    color: ColorResolvable
): Promise<void> {
    const message = await channel
        .send({ embeds: [client.embed().setColor(color).setDescription(description)] })
        .catch(() => null);
    if (message) expire(client, message);
}

async function fetchMock(
    channel: BaseGuildTextChannel,
    messageId: string
): Promise<Message | undefined> {
    return await channel.messages.fetch({ message: messageId, cache: true }).catch(() => undefined);
}

function mockRender(
    client: BootstrapClient,
    embed: EmbedBuilder,
    listening: boolean,
    hasCurrent: boolean
): MockPayload {
    const components = mockComponents(hasCurrent);
    return listening
        ? { ...withLiveBadge(client, embed), components }
        : { embeds: [embed], components, attachments: [] };
}

async function refreshMock(
    client: BootstrapClient,
    message: Message,
    player: Dispatcher,
    language: string
): Promise<void> {
    const guildId = message.guildId;
    if (!guildId) return;
    const listening = await listeningActive(client, guildId);
    const embed = player.current
        ? nowPlayingEmbed(client, player.current, 'mock', language)
        : idleEmbed(client, language);
    await message
        .edit(mockRender(client, embed, listening, Boolean(player.current)))
        .catch(error => client.logger.error(`[setup] mock edit failed: ${error}`));
}

async function enqueueSingle(
    client: BootstrapClient,
    player: Dispatcher,
    message: Message<true>,
    channel: BaseGuildTextChannel,
    track: Song,
    limits: Awaited<ReturnType<typeof getPlayLimits>>,
    language: string
): Promise<boolean> {
    const rejection = checkTrack(player, track, message.author.id, limits, [], language);
    if (rejection) {
        await sendTransient(client, channel, rejection, client.color.red);
        return false;
    }
    player.enqueue(track);
    await player.isPlaying();
    await sendTransient(
        client,
        channel,
        copy(language, 'addedToQueue', {
            title: track.info.title,
            uri: String(track.info.uri),
        }),
        client.color.main
    );
    return true;
}

async function setupStart(
    client: BootstrapClient,
    query: string,
    player: Dispatcher,
    message: Message<true>,
    language?: string
): Promise<void> {
    const data = await client.db.setup.getSetup(message.guild.id);
    if (!data) return;
    const channel = message.channel;
    if (!(channel instanceof BaseGuildTextChannel)) return;
    const mock = await fetchMock(channel, data.messageId);
    if (!mock) return;
    const lang = language ?? (await guildLanguage(client, message.guild.id));

    const refusal = await blacklistRefusal(client, message.guild.id, message.author.id, lang);
    if (refusal) {
        return await sendTransient(client, channel, refusal, client.color.red);
    }

    try {
        const limits = await getPlayLimits(client, player.guildId);
        const result = await client.queue.search(query, client.config.prefixSearchEngine);
        if (!result) {
            return await sendTransient(
                client,
                channel,
                copy(lang, 'searchError'),
                client.color.red
            );
        }

        if (result.loadType === LoadType.ERROR) {
            return await sendTransient(
                client,
                channel,
                copy(lang, 'searchFailed'),
                client.color.red
            );
        }
        if (result.loadType === LoadType.EMPTY) {
            return await sendTransient(client, channel, copy(lang, 'noResults'), client.color.red);
        }

        if (result.loadType === LoadType.TRACK || result.loadType === LoadType.SEARCH) {
            const raw = result.loadType === LoadType.TRACK ? result.data : result.data[0];
            if (!raw) return;
            const track = player.buildTrack(raw, message.author);
            if (!(await enqueueSingle(client, player, message, channel, track, limits, lang)))
                return;
            const shown = player.current;
            if (shown) {
                await mock
                    .edit({ embeds: [nowPlayingEmbed(client, shown, 'request', lang)] })
                    .catch(() => {});
            }
            return;
        }

        if (result.loadType !== LoadType.PLAYLIST) return;
        // The playlist caps, admission and autoplay seeding are the /play
        // pipeline's; only the request-channel notice and panel differ.
        const selection = resolvePlayTracks(result, {
            playlistSizeLimit: client.config.maxPlaylistSize,
            playlistTrackLimit: limits.maxPlaylistTracks,
            playlistLengthLimit: limits.maxPlaylistLength,
        });
        if (!selection.ok) {
            const text =
                selection.reason === 'playlistTooLong'
                    ? copy(lang, 'playlistTooLong', { max: selection.max })
                    : copy(lang, 'noResults');
            return await sendTransient(client, channel, text, client.color.red);
        }

        const queued = queuePlayTracks(player, message.author, selection, {
            mode: 'queue',
            limits,
            language: lang,
            seedPlaylist: true,
        });
        void player.persist();
        await player.isPlaying();
        const count = queued.accepted.length;
        const skipped = selection.droppedByLength + queued.rejected;
        const addedKey =
            count === 1
                ? skipped > 0
                    ? 'addedOneSkipped'
                    : 'addedOne'
                : skipped > 0
                  ? 'addedManySkipped'
                  : 'addedMany';
        await sendTransient(
            client,
            channel,
            copy(lang, addedKey, { count, skipped }),
            client.color.main
        );

        // The panel mirrors what is actually playing; the first requested
        // track is only current if playback was idle when the playlist landed.
        const shown = player.current;
        if (shown) {
            await mock
                .edit({ embeds: [nowPlayingEmbed(client, shown, 'request', lang)] })
                .catch(() => {});
        }
    } catch (error) {
        client.logger.error(error);
        await sendTransient(client, channel, copy(lang, 'requestFailed'), client.color.red);
    }
}

async function trackStart(
    msgId: string,
    channel: BaseGuildTextChannel,
    player: Dispatcher,
    track: Song,
    client: BootstrapClient,
    language: string
): Promise<void> {
    if (!player.current) return;
    const mock = await fetchMock(channel, msgId);
    if (mock) {
        await refreshMock(client, mock, player, language);
        return;
    }

    const message = await channel
        .send({
            embeds: [nowPlayingEmbed(client, track, 'mock', language)],
            components: mockComponents(Boolean(player.current)),
        })
        .catch(() => null);
    if (!message) return;
    client.logger.warn(
        `[setup] mock message ${msgId} was not fetchable in ${channel.id}; posted a new one ${message.id}`
    );
    await client.db.setup.setSetup(channel.guild.id, channel.id, message.id);
}

async function updateSetup(client: BootstrapClient, guild: Guild): Promise<void> {
    const setup = await client.db.setup.getSetup(guild.id);
    if (!setup?.textId) return;
    const channel = guild.channels.cache.get(setup.textId);
    if (!(channel instanceof BaseGuildTextChannel)) return;
    const mock = await fetchMock(channel, setup.messageId);
    if (!mock) return;

    const player = client.queue.get(guild.id);
    const language = await guildLanguage(client, guild.id);
    if (player?.current) {
        await refreshMock(client, mock, player, language);
        return;
    }
    const listening = await listeningActive(client, guild.id);
    await mock
        .edit(mockRender(client, idleEmbed(client, language), listening, false))
        .catch(() => {});
}

async function buttonReply(
    interaction: SetupInteraction,
    text: string,
    color: ColorResolvable
): Promise<void> {
    const payload = { embeds: [new EmbedBuilder().setColor(color).setDescription(text)] };
    // A defer is not a reply: `followUp()` would add a second message and leave
    // the deferred "thinking" placeholder up forever. Edit the deferred reply.
    const message =
        interaction.deferred || interaction.replied
            ? await interaction.editReply(payload).catch(() => null)
            : await interaction.reply(payload).catch(() => null);
    if (!message) return;

    const timer = setTimeout(() => {
        if (!interaction.ephemeral) void message.delete().catch(() => {});
    }, 2000);
    timer.unref();
}

async function oops(channel: BaseGuildTextChannel, text: string): Promise<void> {
    try {
        const message = await channel.send({
            embeds: [new EmbedBuilder().setColor('Red').setDescription(text)],
        });
        const timer = setTimeout(() => {
            void message.delete().catch(() => {});
        }, 12_000);
        timer.unref();
    } catch (error) {
        console.error(error);
    }
}

const setupJanitors = new Map<string, NodeJS.Timeout>();

/** Empty the request channel and post a fresh idle mock once per boot. */
export async function resetSetupChannel(
    client: BootstrapClient,
    setup: { guildId: string; textId: string }
): Promise<void> {
    const guild = client.guilds.cache.get(setup.guildId);
    const channel = guild?.channels.cache.get(setup.textId);
    if (!guild || !(channel instanceof BaseGuildTextChannel)) return;

    const removed = await purgeRequestChannel(client, channel);

    try {
        const listening = await listeningActive(client, guild.id);
        const language = await guildLanguage(client, guild.id);
        const message = await channel.send(
            mockRender(client, idleEmbed(client, language), listening, false)
        );
        await client.db.setup.setSetup(guild.id, channel.id, message.id);
    } catch (error) {
        client.logger.error(`[setup] could not post a fresh mock in ${channel.id}: ${error}`);
    }
    client.logger.info(`[setup] ${channel.name}: purged ${removed} messages`);
}

async function purgeRequestChannel(
    client: BootstrapClient,
    channel: BaseGuildTextChannel
): Promise<number> {
    let removed = 0;
    try {
        for (let pass = 0; pass < MOCK_PURGE_PASSES; pass++) {
            const messages = await channel.messages.fetch({ limit: 100 });
            if (!messages.size) break;
            const recent = messages.filter(
                message => Date.now() - message.createdTimestamp < TWO_WEEKS_MS
            );
            if (!recent.size) break;
            removed += (await channel.bulkDelete(recent, true)).size;
            if (messages.size < 100) break;
        }
    } catch (error) {
        client.logger.error(`[setup] purge of ${channel.id} failed: ${error}`);
    }
    return removed;
}

export function stopSetupJanitor(guildId: string): void {
    const timer = setupJanitors.get(guildId);
    if (!timer) return;
    clearInterval(timer);
    setupJanitors.delete(guildId);
}

export function startSetupJanitor(client: BootstrapClient, guildId: string): void {
    const seconds = client.config.setupCleanupInterval;
    if (!seconds || seconds <= 0) return;
    const existing = setupJanitors.get(guildId);
    if (existing) clearInterval(existing);

    const timer = setInterval(async () => {
        try {
            const setup = await client.db.setup.getSetup(guildId);
            if (!setup) {
                stopSetupJanitor(guildId);
                return;
            }
            const guild = client.guilds.cache.get(guildId);
            const channel = guild?.channels.cache.get(setup.textId);
            if (!(channel instanceof BaseGuildTextChannel)) return;

            const messages = await channel.messages.fetch({ limit: 50 });
            const player = client.queue.get(guildId);
            // The guild setting owns message lifetime; `0` means never
            // auto-delete, so it must not fall back to the global default.
            const settings = await client.db.guilds.settings(guildId).catch(() => ({}));
            const configured = deleteAfterSeconds(settings) ?? client.config.deleteAfter ?? 0;
            const graceMs = Math.max(5000, configured * 1000);
            const stale = messages.filter(
                message =>
                    message.id !== setup.messageId &&
                    !message.author.bot &&
                    !message.pinned &&
                    !player?.hasTrackScopedNowPlayingMessage(message.id) &&
                    Date.now() - message.createdTimestamp > graceMs
            );
            if (!stale.size) return;

            const recent = stale.filter(
                message => Date.now() - message.createdTimestamp < TWO_WEEKS_MS
            );
            if (recent.size) await channel.bulkDelete(recent, true).catch(() => {});
            for (const message of stale.values()) {
                if (recent.has(message.id)) continue;
                await message.delete().catch(() => {});
            }
        } catch (error) {
            client.logger.error(`[setup] janitor failed for ${guildId}: ${error}`);
        }
    }, seconds * 1000);
    timer.unref();
    setupJanitors.set(guildId, timer);
}

export { setupStart, trackStart, buttonReply, updateSetup, oops };
