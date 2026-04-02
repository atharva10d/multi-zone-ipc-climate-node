// =========================================
// Global State & Configuration
// =========================================
let currentZone = 0; 
let currentTarget = 22;
let historyChart = null;
let updateTimeout = null;

// =========================================
// 1. Ambient Generative Canvas Background
// =========================================
const canvas = document.getElementById('ambient-bg');
const ctx = canvas.getContext('2d');
let width, height;
let orbs = [];

function initCanvas() {
    width = canvas.width = window.innerWidth;
    height = canvas.height = window.innerHeight;
    
    orbs = Array.from({ length: 3 }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.5,
        vy: (Math.random() - 0.5) * 0.5,
        radius: Math.random() * 300 + 200,
    }));
    animateCanvas();
}

function animateCanvas() {
    ctx.clearRect(0, 0, width, height);
    
    let r = 15; let g = 23; let b = 42; 
    if (currentTarget > 25) { r = 40; g = 10; b = 15; } 
    else if (currentTarget < 20) { r = 10; g = 30; b = 40; } 

    orbs.forEach(orb => {
        orb.x += orb.vx;
        orb.y += orb.vy;
        
        if (orb.x < 0 || orb.x > width) orb.vx *= -1;
        if (orb.y < 0 || orb.y > height) orb.vy *= -1;

        const gradient = ctx.createRadialGradient(orb.x, orb.y, 0, orb.x, orb.y, orb.radius);
        gradient.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.8)`);
        gradient.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
        
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(orb.x, orb.y, orb.radius, 0, Math.PI * 2);
        ctx.fill();
    });
    
    requestAnimationFrame(animateCanvas);
}
window.addEventListener('resize', initCanvas);

// =========================================
// 2. Simple Target Control Logic
// =========================================
function changeTarget(change) {
    currentTarget += change;
    document.getElementById('target-temp').textContent = currentTarget;

    clearTimeout(updateTimeout);
    updateTimeout = setTimeout(() => {
        fetch('/api/set_target', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ zone: currentZone, target: currentTarget })
        }).catch(error => console.error('Error updating target:', error));
    }, 300);
}

// =========================================
// 3. Chart.js & Fetching Data
// =========================================
function initChart() {
    const ctx = document.getElementById('historyChart').getContext('2d');
    historyChart = new Chart(ctx, {
        type: 'line',
        data: { labels: [], datasets: [
            { label: 'Ambient (°C)', borderColor: '#facc15', backgroundColor: 'rgba(250, 204, 21, 0.1)', data: [], borderWidth: 2, fill: true, tension: 0.4 },
            { label: 'Target (°C)', borderColor: '#38bdf8', borderDash: [5, 5], data: [], borderWidth: 2, fill: false, pointRadius: 0 }
        ]},
        options: {
            responsive: true, maintainAspectRatio: false, animation: false,
            scales: {
                y: { grid: { color: 'rgba(255, 255, 255, 0.05)' }, ticks: { color: '#9ca3af' } },
                x: { grid: { display: false }, ticks: { color: '#9ca3af', maxTicksLimit: 6 } }
            },
            plugins: { legend: { labels: { color: '#9ca3af', font: { family: 'Orbitron' } } } }
        }
    });
}

function fetchState() {
    fetch(`/api/state?zone=${currentZone}`)
        .then(res => res.json())
        .then(data => {
            document.getElementById('current-zone-name').textContent = data.zone_name;
            document.getElementById('current-temp').textContent = data.current_temp;
            
            if (!updateTimeout || currentTarget === data.target_temp) {
                currentTarget = data.target_temp;
                document.getElementById('target-temp').textContent = currentTarget;
            }

            const powerDisplay = document.getElementById('power-display');
            const fanIcon = document.getElementById('ac-fan');
            powerDisplay.textContent = `Level ${data.power_level}`;
            
            // Fix for SVGs class resets
            fanIcon.setAttribute('class', 'fan-icon'); 
            
            if(data.power_level === 5) {
                powerDisplay.style.color = '#f43f5e'; 
                fanIcon.classList.add('fan-spin-turbo');
                document.getElementById('est-watts').textContent = '2400';
            } else if(data.power_level >= 3) {
                powerDisplay.style.color = '#38bdf8'; 
                fanIcon.classList.add('fan-spin-fast');
                document.getElementById('est-watts').textContent = '1200';
            } else if (data.power_level > 0) {
                powerDisplay.style.color = '#10b981';
                fanIcon.classList.add('fan-spin-slow');
                document.getElementById('est-watts').textContent = '400';
            } else {
                powerDisplay.style.color = '#9ca3af';
                document.getElementById('est-watts').textContent = '15'; 
            }

            if (data.telemetry) {
                document.getElementById('tel-pid').textContent = data.telemetry.server_pid;
                document.getElementById('tel-threads').textContent = data.telemetry.active_threads;
                document.getElementById('tel-latency').textContent = data.telemetry.ipc_latency_ms;
                document.getElementById('tel-buffer').textContent = data.telemetry.buffer_size;
            }
        });
}

function fetchHistory() {
    fetch(`/api/history?zone=${currentZone}`)
        .then(res => res.json())
        .then(data => {
            if (!historyChart) return;
            historyChart.data.labels = data.history.map(p => p.time);
            historyChart.data.datasets[0].data = data.history.map(p => p.current);
            historyChart.data.datasets[1].data = data.history.map(p => p.target);
            historyChart.update();
        });
}

function fetchLogs() {
    fetch('/api/logs')
        .then(res => res.json())
        .then(data => {
            const logs = data.logs;
            const alertList = document.getElementById('alert-list');

            if (logs.length > 0) {
                const placeholder = alertList.querySelector('.placeholder');
                if (placeholder) placeholder.remove();

                logs.forEach(logText => {
                    const li = document.createElement('li');
                    const timeStamp = new Date().toLocaleTimeString([], { hour12: false });
                    li.textContent = `[${timeStamp}] ${logText}`;
                    
                    alertList.prepend(li);
                    
                    if (alertList.children.length > 50) {
                        alertList.removeChild(alertList.lastChild);
                    }
                });
            }
        });
}

// =========================================
// 4. UI Interactions
// =========================================
function setMode(mode) {
    document.querySelectorAll('.mode-btn').forEach(btn => btn.classList.remove('active'));
    document.getElementById(`mode-${mode}`).classList.add('active');

    fetch('/api/set_mode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ zone: currentZone, mode: mode })
    }).then(() => fetchState());
}

function switchZone(zoneId) {
    currentZone = zoneId;
    document.querySelectorAll('.zone-btn').forEach(btn => btn.classList.remove('active'));
    document.getElementById(`tab-${zoneId}`).classList.add('active');
    
    document.querySelectorAll('.mode-btn').forEach(btn => btn.classList.remove('active'));
    document.getElementById('mode-normal').classList.add('active');

    fetchState();
    fetchHistory();
}

// =========================================
// Boot Sequence
// =========================================
document.addEventListener("DOMContentLoaded", () => {
    initCanvas();
    initChart();       
    fetchState();      
    fetchHistory();    
    fetchLogs();       

    setInterval(fetchState, 1000);   
    setInterval(fetchHistory, 2000); 
    setInterval(fetchLogs, 2500);    
});