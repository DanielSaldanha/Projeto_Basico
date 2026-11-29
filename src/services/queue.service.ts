import { getChannel } from "../configs/rabbitmq/rabbitmq"
import { randomUUID } from "node:crypto";

export async function enqueue(dados: string): Promise<boolean> {
    try {
        const channel = await getChannel();
        const ok = channel.sendToQueue("events_userPrompt", Buffer.from(dados), {
            persistent: true,
            messageId: randomUUID()
        });
        if (!ok) {
            throw new Error("mensagem não confirmada pelo broker")
        }
        return true
    } catch (err) { throw new Error("erro ao tentar enfileirar prompt " + err) }
}