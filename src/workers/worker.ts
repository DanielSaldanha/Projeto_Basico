import { getChannel } from "../configs/rabbitmq/rabbitmq";
import 'dotenv/config';
import { prisma } from "../configs/prisma/prisma";

import { idempotenceProcessedMessages } from "../services/service"

// async function startWorker() {
//     try {
//         const channel = await getChannel();
//         await channel.prefetch(1); // processa 1 por vez
//         console.log('[Worker Webhook] Conectado e aguardando eventos...');

//         await channel.consume('events_userPrompt', async (msg) => {
//             if (!msg) return;
//             const messageId = msg.properties.messageId;
//             const payload = JSON.parse(msg.content.toString());

//             const client = await prisma.connect();
//             try {
//                 await client.query('BEGIN');

//                 // 1. Tenta "reservar" o ID. Se já existe, é duplicata.
//                 const res = await client.query(
//                     `INSERT INTO mensagens_processadas (message_id)
//        VALUES ($1) ON CONFLICT DO NOTHING`,
//                     [messageId]
//                 );

//                 if (res.rowCount === 0) {
//                     // Já processada: descarta com segurança
//                     await client.query('ROLLBACK');
//                     channel.ack(msg);
//                     return;
//                 }

//                 // 2. Efeito de negócio na MESMA transação
//                 await client.query(
//                     `UPDATE contas SET saldo = saldo + $1 WHERE id = $2`,
//                     [payload.valor, payload.contaId]
//                 );

//                 await client.query('COMMIT');
//                 channel.ack(msg); // 3. ack só depois do commit
//             } catch (err) {
//                 await client.query('ROLLBACK');
//                 channel.nack(msg, false, false); // ou requeue, conforme sua política de retry
//             } finally {
//                 client.release();
//             }
//         }, { noAck: false });

//     } catch (err) {
//         throw new Error("erro: " + err)
//     }
// }

async function startWorker_v2() {
    try {
        const channel = await getChannel();
        await channel.prefetch(1); // processa 1 por vez
        console.log('[Worker Webhook] Conectado e aguardando eventos...');

        await channel.consume('events_userPrompt', async (msg) => {
            if (!msg) return;
            const messageId = msg.properties.messageId;
            const payload = JSON.parse(msg.content.toString());// pronto para ser processado, mas esta simulação é para testar a idempotência

            try {

                // 1. Tenta "reservar" o ID. Se já existe, é duplicata.
                try { const res = await idempotenceProcessedMessages(messageId) }
                catch (err) {
                    // Já processada: descarta com segurança
                    channel.ack(msg);
                    return;
                }

                channel.ack(msg); // 3. ack só depois do commit

            } catch (err) {
                channel.nack(msg, false, false); // ou requeue, conforme sua política de retry
            }

        }, { noAck: false });// após o recebiomento do ack o job é deletado da fila

    } catch (err) {
        throw new Error("erro: " + err)
    }
}



const QUEUE_NAME = 'processamento.pedidos';
const DLQ_NAME = 'processamento.pedidos.dlq';
const MAX_RETRIES = 4;
const BASE_DELAY_MS = 2000; // 2 segundos na primeira falha

async function processarRegraDeNegocio(data: unknown): Promise<void> {//retorna erro propositalmente, afim de testar o retry sempre que possivel
    // Simulação de processamento que pode falhar
    throw new Error('Serviço externo indisponível');
}

async function startWorker_v3_withRetry() {
    try {
        const channel = await getChannel();
        //sem o prefetch o worker acaba tentando processar varias mensagens ao mesmo tempo 
        await channel.prefetch(1); // processa 1 por vez
        console.log('[Worker Webhook] Conectado e aguardando eventos...');

        await channel.consume('events_userPrompt', async (msg) => {
            if (!msg) return;
            const messageId = msg.properties.messageId;

            //cabeçalho unico por operação que não precisa ser configurado na fila
            const headers = msg.properties.headers || {};
            const retryCount = Number(headers['x-retry-count'] || 0);

            try {

                const payload = JSON.parse(msg.content.toString());
                await processarRegraDeNegocio(payload);
                channel.ack(msg); // 3. ack só depois do commit

            } catch (error) {
                if (retryCount < MAX_RETRIES) {
                    // Cálculo de Backoff Exponencial: 2s, 4s, 8s, 16s... + jitter
                    const exponentialDelay = BASE_DELAY_MS * Math.pow(2, retryCount);
                    const jitter = Math.floor(Math.random() * 500);
                    const deliveryTimestamp = Date.now() + exponentialDelay + jitter;

                    // Republicação com delay nativo (timestamp Unix futuro em ms)
                    channel.sendToQueue(QUEUE_NAME, msg.content, {
                        persistent: true,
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
//chame uma das duas funções para iniciar o worker (obs: a primeira é inadequada)