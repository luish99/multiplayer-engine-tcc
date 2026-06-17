const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: '*',
        methods: ['GET', 'POST']
    }
});

// ==========================================
// CONFIGURAÇÕES
// ==========================================
const PORT = process.env.PORT || 3000;
const MAX_PLAYERS = 2;

// ==========================================
// ESTADO DO SERVIDOR
// ==========================================
const salas = new Map(); // salaId -> { jogadores: [], partidaIniciada: false }

// ==========================================
// SERVE ARQUIVOS ESTÁTICOS (JOGO EXEMPLO)
// ==========================================
app.use(express.static(path.join(__dirname, '..', 'exemplo-jogo-esfera')));

// Rota principal
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'exemplo-jogo-esfera', 'index.html'));
});

// ==========================================
// LÓGICA DO SERVIDOR MULTIPLAYER
// ==========================================

io.on('connection', (socket) => {
    console.log(`[CONEXÃO] Jogador conectado: ${socket.id}`);

    // ---- ENTRAR NA SALA ----
    socket.on('entrarNaSala', (salaId) => {
        const sala = salas.get(salaId) || { jogadores: [], partidaIniciada: false };
        
        // Verifica se o servidor está cheio
        if (sala.jogadores.length >= MAX_PLAYERS) {
            socket.emit('servidorCheio', 'Servidor cheio. Tente novamente mais tarde.');
            return;
        }

        // Verifica se a partida já está em andamento
        if (sala.partidaIniciada) {
            socket.emit('partidaEmAndamento', 'Partida já em andamento.');
            return;
        }

        // Entra na sala
        socket.join(salaId);
        socket.salaId = salaId;

        const jogador = {
            id: socket.id,
            ready: false,
            color: sala.jogadores.length === 0 ? '#ff4444' : '#4444ff' // Vermelho ou Azul
        };

        sala.jogadores.push(jogador);
        salas.set(salaId, sala);

        // Envia a sessão do próprio jogador
        socket.emit('suaSessao', {
            id: socket.id,
            jogador: jogador
        });

        // Atualiza o lobby para TODOS da sala
        io.to(salaId).emit('salaAtualizada', {
            jogadores: sala.jogadores,
            totalJogadores: sala.jogadores.length,
            partidaIniciada: sala.partidaIniciada
        });

        console.log(`[SALA ${salaId}] ${socket.id} entrou. Total: ${sala.jogadores.length}/${MAX_PLAYERS}`);
    });

    // ---- TOGGLE READY ----
    socket.on('toggleReady', (isReady) => {
        const salaId = socket.salaId;
        if (!salaId) return;

        const sala = salas.get(salaId);
        if (!sala) return;

        const jogador = sala.jogadores.find(j => j.id === socket.id);
        if (jogador) {
            jogador.ready = isReady;
        }

        // Atualiza o lobby para todos
        io.to(salaId).emit('salaAtualizada', {
            jogadores: sala.jogadores,
            totalJogadores: sala.jogadores.length,
            partidaIniciada: sala.partidaIniciada
        });

        // Verifica se todos estão prontos
        const todosProntos = sala.jogadores.length === MAX_PLAYERS && 
                             sala.jogadores.every(j => j.ready);

        if (todosProntos && !sala.partidaIniciada) {
            sala.partidaIniciada = true;
            salas.set(salaId, sala);

            // Inicia a partida para todos
            io.to(salaId).emit('partidaIniciada', {
                jogadores: sala.jogadores
            });

            console.log(`[SALA ${salaId}] Partida iniciada!`);
        }
    });

    // ---- MOVIMENTO DO JOGADOR ----
    socket.on('movimentoJogador', (transformData) => {
        const salaId = socket.salaId;
        if (!salaId) return;

        // Repassa o movimento para TODOS os OUTROS jogadores da sala
        socket.to(salaId).emit('jogadorMoveu', {
            id: socket.id,
            position: transformData.position,
            rotation: transformData.rotation
        });
    });

    // ---- DESCONEXÃO ----
    socket.on('disconnect', () => {
        console.log(`[DESCONEXÃO] Jogador saiu: ${socket.id}`);

        const salaId = socket.salaId;
        if (!salaId) return;

        const sala = salas.get(salaId);
        if (!sala) return;

        // Remove o jogador da sala
        sala.jogadores = sala.jogadores.filter(j => j.id !== socket.id);

        if (sala.jogadores.length === 0) {
            // Sala vazia -> remove
            salas.delete(salaId);
            console.log(`[SALA ${salaId}] Sala removida (vazia).`);
        } else {
            // Se a partida estava em andamento e alguém saiu, reseta
            if (sala.partidaIniciada) {
                sala.partidaIniciada = false;
                sala.jogadores.forEach(j => j.ready = false);
            }

            salas.set(salaId, sala);

            // Notifica os outros jogadores
            io.to(salaId).emit('jogadorDesconectado', socket.id);
            io.to(salaId).emit('salaAtualizada', {
                jogadores: sala.jogadores,
                totalJogadores: sala.jogadores.length,
                partidaIniciada: sala.partidaIniciada
            });
        }
    });
});

// ==========================================
// INICIALIZAÇÃO DO SERVIDOR
// ==========================================
server.listen(PORT, () => {
    console.log('============================================');
    console.log('  MULTIPLAYER ENGINE - SERVIDOR');
    console.log(`  Rodando em: http://localhost:${PORT}`);
    console.log(`  Jogo exemplo: http://localhost:${PORT}/`);
    console.log(`  Máximo de jogadores por sala: ${MAX_PLAYERS}`);
    console.log('============================================');
});