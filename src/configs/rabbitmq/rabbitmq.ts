import amqp from 'amqplib';

const amqpUrl = process.env.AMQP_URL || 'amqp://localhost:5672';

let connection: amqp.ChannelModel | null = null;
let channel: amqp.Channel | null = null;

export async function connectRabbitMQ(): Promise<amqp.Channel> {
    if (!channel) {
        console.log('🔌 Conectando ao RabbitMQ...');
        connection = await amqp.connect(amqpUrl);
        channel = await connection.createChannel();
        console.log('✅ RabbitMQ conectado com sucesso!');
    }
    return channel;
}

export async function disconnectRabbitMQ(): Promise<void> {
    if (channel) {
        await channel.close();
        channel = null;
    }
    if (connection) {
        await connection.close();
        connection = null;
    }
}

let queuesReady = false;

export async function getChannel(): Promise<amqp.Channel> {
    if (!channel) {
        await connectRabbitMQ();
    }
    if (!queuesReady && channel) {
        await channel.assertQueue('events_userPrompt', {
            durable: true,
            arguments: { 'x-queue-type': 'quorum' }
        });
        await channel.assertQueue('events_DLQ', {
            durable: true,
            arguments: { 'x-queue-type': 'quorum' }
        });
        queuesReady = true;
    }
    if (!channel) {
        throw new Error('Falha ao conectar ao RabbitMQ.');
    }
    return channel;
}
export default amqp;