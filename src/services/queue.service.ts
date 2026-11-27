import { getChannel } from "../configs/rabbitmq/rabbitmq"

export async function enqueue(dados: string, userId: string): Promise<boolean> {
    try {
        const channel = await getChannel();
        const ok = channel.sendToQueue("events_userPrompt", Buffer.from(dados), {
            persistent: true,
            messageId: userId//idempotencia
        });
        if (!ok) {
            throw new Error("mensagem não confirmada pelo broker")
        }
        return true
    } catch (err) { throw new Error("erro ao tentar enfileirar prompt " + err) }
}