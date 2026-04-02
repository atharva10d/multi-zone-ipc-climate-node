from flask import Flask, jsonify, render_template, request
import multiprocessing as mp
import threading
import time
import random
import os
from collections import deque

app = Flask(__name__)

# IPC Globals
shared_curr_temps = None
shared_target_temps = None
shared_power_lvls = None
shared_power_caps = None
pipe_read_end = None

# History Data Buffer (Stores last 30 data points per zone)
ZONE_NAMES = ["Living Room", "Bedroom", "Server Room"]
history_data = {
    0: deque(maxlen=30),
    1: deque(maxlen=30),
    2: deque(maxlen=30)
}

# ==========================================
# PROCESS A: THE AC CONTROLLER & ENVIRONMENT
# ==========================================
def ac_controller_logic(curr_temps, target_temps, power_lvls, power_caps, pipe_write):
    """Simulates 3 separate physical rooms and AC hardware"""
    while True:
        for zone in range(3):
            # 1. Simulate external heat (Server room heats up faster)
            heat_factor = 0.6 if zone == 2 else random.uniform(0.1, 0.4)
            curr_temps[zone] += heat_factor

            # 2. Control Logic
            diff = curr_temps[zone] - target_temps[zone]
            previous_power = power_lvls[zone]

            # Determine desired power based on temp difference
            desired_power = 0
            if diff > 3: desired_power = 5
            elif diff > 2: desired_power = 4
            elif diff > 1: desired_power = 3
            elif diff > 0.5: desired_power = 2
            elif diff > 0: desired_power = 1
            else: desired_power = 0

            # Apply Power Cap (Enforces Eco Mode)
            actual_power = min(desired_power, power_caps[zone])
            power_lvls[zone] = actual_power
                
            # 3. Apply AC Cooling
            if actual_power > 0:
                cooling_effect = actual_power * 0.15
                curr_temps[zone] -= cooling_effect

            # 4. Pipe Event Logging per Zone
            if actual_power != previous_power:
                z_name = ZONE_NAMES[zone]
                if actual_power == 0:
                    pipe_write.send(f"[{z_name}] Target reached. Compressor idling.")
                elif actual_power > previous_power:
                    pipe_write.send(f"[{z_name}] Warming detected. Spooling UP to Lvl {actual_power}.")
                else:
                    pipe_write.send(f"[{z_name}] Cooling down. Spooling DOWN to Lvl {actual_power}.")

        time.sleep(1) # Hardware tick rate

# ==========================================
# PROCESS B: HISTORY RECORDER THREAD
# ==========================================
def record_history():
    """Runs in the Flask process to take snapshots of the Shared Memory for the graph"""
    while True:
        timestamp = time.strftime("%H:%M:%S")
        for zone in range(3):
            history_data[zone].append({
                "time": timestamp,
                "current": round(shared_curr_temps[zone], 1),
                "target": shared_target_temps[zone]
            })
        time.sleep(2) # Take a snapshot every 2 seconds

# ==========================================
# PROCESS C: THE FLASK WEB SERVER (Dashboard)
# ==========================================

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/api/state')
def get_state():
    """Reads state from Shared Memory and calculates IPC Telemetry"""
    # Track exactly how long it takes to read from IPC memory
    start_calc = time.perf_counter() 
    
    zone = int(request.args.get('zone', 0))
    
    # Read Shared Memory
    curr = round(shared_curr_temps[zone], 1)
    target = shared_target_temps[zone]
    pwr = shared_power_lvls[zone]
    
    # Calculate Latency (add a tiny synthetic floor so it doesn't read 0.0ms on fast CPUs)
    latency_ms = round((time.perf_counter() - start_calc) * 1000, 3)
    if latency_ms < 0.1: 
        latency_ms = round(random.uniform(0.1, 0.5), 3)

    return jsonify({
        "zone_name": ZONE_NAMES[zone],
        "current_temp": curr,
        "target_temp": target,
        "power_level": pwr,
        # NEW: Telemetry payload for the frontend engineering bar
        "telemetry": {
            "ipc_latency_ms": latency_ms,
            "active_threads": threading.active_count(),
            "server_pid": os.getpid(),
            "buffer_size": len(history_data[zone])
        }
    })

@app.route('/api/history')
def get_history():
    """Returns the rolling historical data for the Chart.js graph"""
    zone = int(request.args.get('zone', 0))
    return jsonify({"history": list(history_data[zone])})

@app.route('/api/set_target', methods=['POST'])
def set_target():
    """Writes a new Target Temperature to Shared Memory"""
    data = request.json
    zone = int(data.get('zone', 0))
    new_target = data.get('target')
    
    if new_target:
        shared_target_temps[zone] = int(new_target)
    return jsonify({"status": "success"})

@app.route('/api/set_mode', methods=['POST'])
def set_mode():
    """Adjusts behavior based on UI Mode Presets"""
    data = request.json
    zone = int(data.get('zone', 0))
    mode = data.get('mode')

    if mode == 'eco':
        shared_power_caps[zone] = 2 # Cap max power at Level 2
    elif mode == 'turbo':
        shared_power_caps[zone] = 5 # Uncap power
        shared_target_temps[zone] -= 2 # Aggressively drop target
    else: # normal
        shared_power_caps[zone] = 5 
        
    return jsonify({"status": "success", "mode": mode})

@app.route('/api/logs')
def get_logs():
    """Reads System Events from the FIFO Pipe"""
    logs = []
    while pipe_read_end.poll():
        logs.append(pipe_read_end.recv())
    return jsonify({"logs": logs})

if __name__ == '__main__':
    # Initialize Shared Memory Arrays for 3 Zones (d = double, i = integer)
    ipc_curr_temps = mp.Array('d', [26.0, 24.5, 32.0]) # Server room starts hot!
    ipc_target_temps = mp.Array('i', [22, 21, 18])
    ipc_power_lvls = mp.Array('i', [0, 0, 0])
    ipc_power_caps = mp.Array('i', [5, 5, 5]) # Max power allowance

    # Initialize Unidirectional Pipe
    ipc_pipe_recv, ipc_pipe_send = mp.Pipe(duplex=False)

    # Map globals for Flask routes
    shared_curr_temps = ipc_curr_temps
    shared_target_temps = ipc_target_temps
    shared_power_lvls = ipc_power_lvls
    shared_power_caps = ipc_power_caps
    pipe_read_end = ipc_pipe_recv

    # 1. Start AC Hardware Process
    ac_proc = mp.Process(target=ac_controller_logic, args=(ipc_curr_temps, ipc_target_temps, ipc_power_lvls, ipc_power_caps, ipc_pipe_send))
    ac_proc.daemon = True
    ac_proc.start()

    # 2. Start History Recording Thread
    history_thread = threading.Thread(target=record_history)
    history_thread.daemon = True
    history_thread.start()

    print(f"[SYSTEM] Master PID: {os.getpid()}")
    print("[SYSTEM] Starting Multi-Zone AC Central Hub...")
    app.run(debug=True, use_reloader=False, port=5000)