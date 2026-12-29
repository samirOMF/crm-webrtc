// --- CONFIGURATION FreePBX ---
const SIP_DOMAIN = 'freepbx.omfomf.dyndns.org';
const WS_SERVER  = 'wss://freepbx.omfomf.dyndns.org:8089/ws';
const EXTENSION  = '200';

let currentSession = null;
let activeTargetNumber = '';
let userAgent;
const login = document.getElementById('sipLogin');
const state = document.getElementById('sipState');

function connectSip(password) {
    if (userAgent) userAgent.stop();
    const ua = new JsSIP.UA({
        sockets: [new JsSIP.WebSocketInterface(WS_SERVER)],
        uri: `sip:${EXTENSION}@${SIP_DOMAIN}`,
        password,
        display_name: `Extension ${EXTENSION}`,
        register: true
    });
    userAgent = ua;
    function status(message, retry = false) {
        if (ua !== userAgent) return;
        state.textContent = message;
        login.hidden = !retry;
    }
    status('Connexion en cours...');
    ua.on('registered', () => status('Extension 200 connectée'));
    ua.on('registrationFailed', () => status('Échec de connexion. Vérifiez vos identifiants.', true));
    ua.on('disconnected', () => status('Serveur déconnecté.', true));
    ua.on('unregistered', () => status('Extension déconnectée.', true));
    ua.start();
}

login.addEventListener('submit', event => {
    event.preventDefault();
    const field = document.getElementById('sipPassword');
    const password = field.value;
    field.value = '';
    if (password) connectSip(password);
});

if (location.protocol === 'file:' || ['localhost', '127.0.0.1'].includes(location.hostname)) {
    const local = document.createElement('script');
    local.src = 'sip.local.js';
    document.head.appendChild(local);
}

// --- GESTION DES MODALES ---
function openAddModal() {
    document.getElementById('addModal').style.display = 'flex';
}

function closeAddModal() {
    document.getElementById('addModal').style.display = 'none';
    document.getElementById('inputName').value = '';
    document.getElementById('inputPhone').value = '';
}

function openCallModal(name, phone) {
    activeTargetNumber = phone;
    document.getElementById('callTargetName').innerText = name;
    document.getElementById('callTargetNumber').innerText = phone;
    document.getElementById('callStatus').innerText = 'Prêt';
    document.getElementById('callModal').style.display = 'flex';
}

function closeCallModal() {
    if (currentSession) {
        console.log("🚫 Fermeture de la fenêtre : interruption de l'appel...");
        currentSession.terminate();
    }
    document.getElementById('callModal').style.display = 'none';
}

// --- AJOUT DE CONTACT ---
function saveContact() {
    const name = document.getElementById('inputName').value.trim();
    const phone = document.getElementById('inputPhone').value.trim();

    if (!name || !phone) {
        alert("Veuillez remplir le nom et le numéro !");
        return;
    }

    addContact(name, phone);
    closeAddModal();
}

function addContact(name, phone) {
    document.getElementById('emptyMsg').hidden = true;
    const card = document.createElement('div');
    card.className = 'contact-card';
    const label = document.createElement('span');
    label.className = 'contact-name';
    label.textContent = name;
    const number = document.createElement('span');
    number.className = 'contact-phone';
    number.textContent = phone;
    number.onclick = () => openCallModal(name, phone);
    card.append(label, number);
    document.getElementById('contactsList').appendChild(card);
}

// --- GESTION DES APPELS WEBRTC ET LOGS ---
function startCall() {
    if (!activeTargetNumber) return;
    if (!userAgent || !userAgent.isRegistered()) {
        document.getElementById('callStatus').innerText = 'Connectez votre extension avant de lancer un appel.';
        return;
    }

    console.log(`📞 Lancement de l'appel vers : ${activeTargetNumber}`);

    const options = {
        mediaConstraints: { audio: true, video: false },
        pcConfig: { iceServers: [] }
    };

    currentSession = userAgent.call(`sip:${activeTargetNumber}@${SIP_DOMAIN}`, options);

    currentSession.on('connecting', () => {
        console.log('📡 Établissement du canal média WebRTC...');
        document.getElementById('callStatus').innerText = 'Connexion...';

        // Attacher l'évènement ontrack immédiatement sur le PeerConnection
        if (currentSession.connection) {
            attachMediaStream(currentSession.connection);
        }
    });

    currentSession.on('peerconnection', (event) => {
        attachMediaStream(event.peerconnection);
    });

    currentSession.on('progress', (event) => {
        const statusCode = event.response.status_code;
        console.log(`ℹ️ Progression de l'appel : réponse SIP ${statusCode}.`);

        if (statusCode === 183 || statusCode === 180) {
            document.getElementById('callStatus').innerText = '🔔 Sonnerie (Early Media)...';

            // Forcer la lecture de l'élément audio
            const remoteAudio = document.getElementById('remoteAudio');
            if (remoteAudio) {
                remoteAudio.play().catch(err => console.warn("Erreur lecture audio early media:", err));
            }
        } else {
            document.getElementById('callStatus').innerText = 'Mise en relation...';
        }
    });

    currentSession.on('confirmed', () => {
        console.log('🗣️ Appel décroché ! Communication en cours.');
        document.getElementById('callStatus').innerText = '🟢 En communication';

        const remoteAudio = document.getElementById('remoteAudio');
        if (remoteAudio) {
            remoteAudio.play().catch(err => console.warn("Erreur lecture audio communication:", err));
        }
    });

    currentSession.on('ended', () => {
        console.log('📴 Appel terminé.');
        document.getElementById('callStatus').innerText = 'Appel terminé';
        cleanupAudio();
        currentSession = null;
    });

    currentSession.on('failed', (e) => {
        console.error('💥 Échec de l\'appel :', e.cause);
        document.getElementById('callStatus').innerText = `Échec : ${e.cause}`;
        cleanupAudio();
        currentSession = null;
    });
}

// Helper pour lier le flux WebRTC à l'élément <audio>
function attachMediaStream(pc) {
    pc.ontrack = (trackEvent) => {
        console.log("🎵 Flux audio reçu (Early Media / Active) !");
        const remoteAudio = document.getElementById('remoteAudio');
        const remoteStream = trackEvent.streams[0] || new MediaStream([trackEvent.track]);
        remoteAudio.srcObject = remoteStream;
        remoteAudio.play().catch(err => console.warn("Autoplay bloque par le navigateur:", err));
    };
}

function cleanupAudio() {
    const remoteAudio = document.getElementById('remoteAudio');
    if (remoteAudio) {
        remoteAudio.srcObject = null;
    }
}

function terminateCall() {
    if (currentSession) {
        console.log("🛑 Action utilisateur : Raccrocher l'appel");
        currentSession.terminate();
    }
}