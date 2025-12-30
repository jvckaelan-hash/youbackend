const express = require('express');
const cors = require('cors');
const multer = require('multer');
const { Pool } = require('pg');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.json());

// --- 1. CONNEXION BASE DE DONNÉES (Configurée pour Render) ---
const pool = new Pool({
  connectionString: process.env.DATABASE_URL, // Render remplira cette variable automatiquement
  ssl: { rejectUnauthorized: false }          // Obligatoire pour les connexions sécurisées Render
});

// --- 2. CONFIGURATION DE L'UPLOAD VIDÉO (Stockage temporaire) ---
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, '/tmp/'), // /tmp/ est le seul dossier autorisé en écriture sur Render Free
  filename: (req, file, cb) => cb(null, Date.now() + '-' + file.originalname)
});
const upload = multer({ storage: storage });

// --- 3. L'ALGORITHME DE MATCHING (Le Cerveau de "YOU") ---
const calculateScore = (candidateSkills, jobSkills) => {
    let score = 0;
    let maxScore = 0;
    
    // On compare les compétences envoyées par le candidat avec celles de l'offre
    jobSkills.forEach(jSkill => {
        maxScore += jSkill.weight;
        if (candidateSkills.some(cs => cs.toLowerCase().trim() === jSkill.name.toLowerCase().trim())) {
            score += jSkill.weight;
        }
    });

    return maxScore === 0 ? 0 : Math.round((score / maxScore) * 100);
};

// --- 4. LES ROUTES (Points d'entrée de l'application) ---

// A. Récupérer toutes les offres d'emploi
app.get('/api/jobs', async (req, res) => {
    try {
        const result = await pool.query('SELECT * FROM jobs');
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: "Erreur lors de la récupération des jobs" });
    }
});

// B. Postuler (C'est ici que la magie opère)
app.post('/api/apply', upload.single('video'), async (req, res) => {
    try {
        const { jobId, name, email, skills } = req.body;
        const videoPath = req.file ? req.file.path : null;

        // 1. Récupérer les compétences requises pour ce job précis
        const jobResult = await pool.query('SELECT skills_json FROM jobs WHERE id = $1', [jobId]);
        if (jobResult.rows.length === 0) return res.status(404).send("Job non trouvé");
        
        const jobSkills = jobResult.rows[0].skills_json;

        // 2. Lancer l'algorithme de matching
        const candidateSkillsArray = JSON.parse(skills); // On transforme la liste texte en tableau
        const matchScore = calculateScore(candidateSkillsArray, jobSkills);

        // 3. Enregistrer la candidature et le score en base de données
        const newApp = await pool.query(
            'INSERT INTO applications (job_id, candidate_name, candidate_email, video_path, match_score) VALUES ($1, $2, $3, $4, $5) RETURNING *',
            [jobId, name, email, videoPath, matchScore]
        );

        res.json({ 
            success: true, 
            score: matchScore, 
            message: `Bravo ${name}, votre profil match à ${matchScore}% !` 
        });

    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Erreur lors de l'envoi de la candidature" });
    }
});

// C. Route pour le recruteur (Voir les candidats triés par score)
app.get('/api/admin/applications/:jobId', async (req, res) => {
    try {
        const { jobId } = req.params;
        const result = await pool.query(
            'SELECT * FROM applications WHERE job_id = $1 ORDER BY match_score DESC',
            [jobId]
        );
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: "Erreur lors de la récupération des candidats" });
    }
});

// --- 5. LANCEMENT DU SERVEUR ---
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
    console.log(`🚀 Serveur YOU démarré sur le port ${PORT}`);
});
