import { getChannel } from "../configs/rabbitmq/rabbitmq";
import 'dotenv/config';

import { idempotenceProcessedMessages, cleanIdempotence } from "../services/service"


const QUEUE_NAME = 'events_userPrompt';
const DLQ_NAME = 'events_DLQ';
const MAX_RETRIES = 4;
const BASE_DELAY_MS = 2000; // 2 segundos na primeira falha

async function processarRegraDeNegocio(data: unknown): Promise<void> {//retorna erro propositalmente, afim de testar o retry sempre que possivel
    // Simulação de processamento que pode falhar
    throw new Error('Serviço externo indisponível');
}

async function startWorker() {
    try {
        const channel = await getChannel();
        //sem o prefetch o worker acaba tentando processar varias mensagens ao mesmo tempo 
        await channel.prefetch(1); // processa 1 por vez
        console.log('[Worker Webhook] Conectado e aguardando eventos...');

        await channel.consume('events_userPrompt', async (msg) => {
            if (!msg) return;
            const messageId = msg.properties.messageId;
            const headers = msg.properties.headers || {};
            const retryCount = Number(headers['x-retry-count'] || 0);

            if (!messageId) { channel.nack(msg, false, false); return; }

            try {
                // 1. Tenta "reservar" o ID. Se já existe, é duplicata.
                const res = await idempotenceProcessedMessages(messageId)
                if (res === null) {
                    // Já processada: descarta com segurança
                    channel.ack(msg);
                    return;
                }

                const payload = JSON.parse(msg.content.toString());
                await processarRegraDeNegocio(payload);// habilite caso esteja afim de testar o sistema de retry
                channel.ack(msg);

            } catch (error) {
                if (retryCount < MAX_RETRIES) {
                    // Cálculo de Backoff Exponencial: 2s, 4s, 8s, 16s... + jitter
                    const exponentialDelay = BASE_DELAY_MS * Math.pow(2, retryCount);
                    const jitter = Math.floor(Math.random() * 500);
                    const deliveryTimestamp = Date.now() + exponentialDelay + jitter;

                    // Republicação com delay nativo (timestamp Unix futuro em ms)
                    await cleanIdempotence(messageId)
                    channel.sendToQueue(QUEUE_NAME, msg.content, {
                        persistent: true,
                        messageId: msg.properties.messageId,// ou preencha com a const messageId
                        headers: {
                            ...headers,
                            'x-retry-count': retryCount + 1,
                            'x-opt-delivery-time': deliveryTimestamp,
                        },
                    });

                    // Remove a mensagem original falhada da fila
                    channel.ack(msg);
                } else {
                    // Esgotou tentativas: envia para DLQ
                    channel.sendToQueue(DLQ_NAME, msg.content, {
                        persistent: true,
                        messageId: msg.properties.messageId,
                        headers: {
                            ...headers,
                            'x-last-error': error instanceof Error ? error.message : 'Erro desconhecido',
                        },
                    });

                    channel.ack(msg);
                }
            }
        }, { noAck: false });

    } catch (err) {
        throw new Error("erro: " + err)
    }
}

startWorker();