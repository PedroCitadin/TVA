require('dotenv').config();

const path = require('path');
const express = require('express');
const { initDb } = require('./db');
const videoRoutes = require('./routes/videos');

const app = express();
const port = process.env.PORT || 3000;

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

app.use(videoRoutes);

app.use((error, req, res, next) => {
  console.error('[server] Erro:', error);
  const status = error.status || 500;
  if (req.path.startsWith('/api/')) {
    res.status(status).json({
      error: error.message || 'Erro interno do servidor.'
    });
    return;
  }
  res.status(status).send(error.message || 'Erro interno do servidor.');
});

initDb()
  .then(() => {
    app.listen(port, () => {
      console.log(`Training Video Analyzer rodando em http://localhost:${port}`);
      console.log('Coloque seus videos na pasta /videos e clique em "Escanear pasta".');
    });
  })
  .catch((error) => {
    console.error('Falha ao inicializar banco de dados:', error);
    process.exit(1);
  });
