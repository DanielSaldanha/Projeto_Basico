import { getChannel } from "../rabbitmq/rabbitmq";
import 'dotenv/config';
import { prisma } from "../prisma/prisma";

import { create_verify_processedMessages } from "../services/service"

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
                try { const res = await create_verify_processedMessages(messageId) }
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

//chame uma das duas funções para iniciar o worker (obs: a primeira é inadequada)