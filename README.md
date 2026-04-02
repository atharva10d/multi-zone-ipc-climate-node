1. Project Overview

Briefly explain what the project is (a simulation of a smart-home AC hub).

Mention that the primary goal was to explore Inter-Process Communication (IPC) by completely decoupling the physical hardware simulation from the web server.

2. Tech Stack Highlights

Backend: Python 3, multiprocessing library (mp.Array, mp.Pipe), threading, Flask API.

Frontend: Vanilla JavaScript, HTML5 Canvas (Generative Background), Custom CSS3 (Bento Box Grid, Glassmorphism), Chart.js.

3. System Architecture (The most important part)
Explain the three concurrent processes running in your application:

Process A (Hardware Logic): Runs infinitely in the background, simulating heat generation and compressor logic independently for 3 zones.

Process B (History Thread): Wakes up every 2 seconds to snapshot the shared memory state and push it into a rolling deque buffer for the frontend graph.

Process C (Flask Web Server): Serves the UI and acts as the bridge, reading/writing to the Shared Memory arrays and pulling string events from the Unidirectional Pipe.

4. Key Features

Real-time multi-zone switching without page reloads.

Asynchronous event logging terminal that does not block the main thread.

Live API endpoint metrics (displaying real server PID, active threads, and IPC read latency).

Math-driven SVG animations and dynamic canvas background rendering based on system state.

5. How to Run

Provide the quick setup instructions (e.g., pip install flask, python app.py).