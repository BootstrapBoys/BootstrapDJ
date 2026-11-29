import type { BootstrapClient } from '../../core/index.js';
import { Event } from '../../core/index.js';
import { isStandbyNode } from '../../lib/NodeConfig.js';
import { reportNodeReady } from '../../lib/NodeStatus.js';

export default class NodeReconnect extends Event {
    public constructor(client: BootstrapClient, file: string) {
        super(client, file, { name: 'nodeReconnect' });
    }

    public async run(node: string): Promise<void> {
        const configured = this.client.config.lavalink.map(option => option.name);
        if (isStandbyNode(node, configured)) {
            this.client.logger.info(`[nodes] standby node "${node}" reconnected`);
            return;
        }
        reportNodeReady(this.client, node, 'reconnect');
    }
}
