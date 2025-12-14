import "./style.css";
import * as THREE from "three";
import * as lil from "lil-gui";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { FontLoader } from 'three/examples/jsm/loaders/FontLoader.js';
import { TextGeometry } from 'three/examples/jsm/geometries/TextGeometry.js';

/**
 * Debug
 */
const gui = new lil.GUI({ closed: true, width: 400 });
gui.close();
gui.hide();

// Toggle GUI visibility with 'd' key
window.addEventListener('keydown', (event) => {
  if (event.key === 'd' || event.key === 'D') {
    if (gui._hidden) {
      gui.show();
    } else {
      gui.hide();
    }
  }
});

/**
 * Textures
 */
const loadingManager = new THREE.LoadingManager();

const textureLoader = new THREE.TextureLoader(loadingManager);
const texture = textureLoader.load("./logo.svg");
const matcapTexture = textureLoader.load("./textures/matcaps/2.png");

/**
 * Base
 */
// Canvas
const canvas = document.querySelector("canvas.webgl");

// Scene
const scene = new THREE.Scene();

// Create group for both boxes to rotate together
const boxGroup = new THREE.Group();
scene.add(boxGroup);

// Create group for pose visualization
const posePointsGroup = new THREE.Group();
posePointsGroup.visible = false;
scene.add(posePointsGroup);

// Sizes
const sizes = {
  width: window.innerWidth,
  height: window.innerHeight,
};

// PoseNet setup
let video;
let poseNet;
let poses = [];
let facePosition = { x: 0, y: 0, distance: 10 }; // distance in feet
let smoothedFacePosition = { x: 0, y: 0, distance: 10 }; // Heavily smoothed position
let smoothedRotation = { x: 0, y: 0 };
const facePositionSmoothing = 0.08; // Even heavier smoothing for position
const rotationSmoothing = 0.03; // Slower rotation smoothing
const velocitySmoothing = 0.02;

// Set up video and PoseNet
if (typeof ml5 !== 'undefined' && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
  video = document.getElementById('video');
  video.width = 640;
  video.height = 480;
  
  // Start video capture
  navigator.mediaDevices.getUserMedia({ video: true })
    .then((stream) => {
      video.srcObject = stream;
      video.play();
      
      // Initialize PoseNet
      poseNet = ml5.poseNet(video, modelLoaded);
      poseNet.on('pose', (results) => {
        poses = results;
      });
    })
    .catch((err) => {
      console.log('Camera access denied or not available:', err);
    });
} else {
  console.log('Camera API not available. Make sure you are using HTTPS or localhost.');
}

function modelLoaded() {
  console.log('PoseNet model loaded');
}

// Calculate face position and distance
function updateFaceTracking() {
  if (poses.length > 0) {
    const pose = poses[0].pose;
    
    // Clear existing pose points
    while (posePointsGroup.children.length > 0) {
      const child = posePointsGroup.children[0];
      if (child.geometry) child.geometry.dispose();
      if (child.material) child.material.dispose();
      posePointsGroup.remove(child);
    }
    
    // Draw all keypoints
    const keypoints = poses[0].pose.keypoints;
    keypoints.forEach(keypoint => {
      if (keypoint.score > 0.2) { // Only show confident points
        const sphere = new THREE.Mesh(
          new THREE.SphereGeometry(0.3, 16, 16),
          new THREE.MeshBasicMaterial({ color: 0x00ff00 })
        );
        
        // Map video coordinates to 3D space (mirror horizontally)
        const x = -((keypoint.position.x / video.width) * 2 - 1) * 20;
        const y = -(((keypoint.position.y / video.height) * 2 - 1) * 15);
        sphere.position.set(x, y, 20);
        posePointsGroup.add(sphere);
      }
    });
    
    // Get center of upper body for more stable tracking
    // Average multiple keypoints for stability
    let centerX = 0;
    let centerY = 0;
    let pointCount = 0;
    
    const trackingPoints = [pose.nose, pose.leftShoulder, pose.rightShoulder, pose.leftEye, pose.rightEye];
    trackingPoints.forEach(point => {
      if (point && point.confidence > 0.3) {
        centerX += point.x;
        centerY += point.y;
        pointCount++;
      }
    });
    
    if (pointCount > 0) {
      centerX /= pointCount;
      centerY /= pointCount;
      
      // Normalize coordinates to -1 to 1 range (invert X for correct direction)
      const normalizedX = -((centerX / video.width) * 2 - 1);
      const normalizedY = -((centerY / video.height) * 2 - 1);
      
      // Calculate distance based on shoulder width (more stable for far distances)
      // Closer = shoulders further apart in pixels
      let shoulderWidth = 80; // default for ~6 feet away
      if (pose.leftShoulder && pose.rightShoulder) {
        const dx = pose.leftShoulder.x - pose.rightShoulder.x;
        const dy = pose.leftShoulder.y - pose.rightShoulder.y;
        shoulderWidth = Math.sqrt(dx * dx + dy * dy);
      }
      
      // Map shoulder width to feet (calibrated for 6-10 feet range)
      // shoulderWidth of ~60 pixels = 10 feet away
      // shoulderWidth of ~180 pixels = 1 foot away
      // Linear mapping: distance = 10 - (shoulderWidth - 60) / 12
      const estimatedDistance = Math.max(1, Math.min(10, 10 - (shoulderWidth - 60) / 12));
      
      facePosition.x = normalizedX;
      facePosition.y = normalizedY;
      facePosition.distance = estimatedDistance;
    }
  }
  
  // Apply heavy smoothing to reduce jumpiness
  smoothedFacePosition.x += (facePosition.x - smoothedFacePosition.x) * facePositionSmoothing;
  smoothedFacePosition.y += (facePosition.y - smoothedFacePosition.y) * facePositionSmoothing;
  smoothedFacePosition.distance += (facePosition.distance - smoothedFacePosition.distance) * facePositionSmoothing;
}

// Helper to generate a random color
function getRandomColor() {
  return Math.floor(Math.random() * 0xffffff);
}

// Helper to create a material with a given color and the logo texture
function createLogoMaterial(color) {
  return new THREE.MeshBasicMaterial({
    color,
    map: texture,
    transparent: true,
    opacity: 0.9,
  });
}

// Create an array of 6 materials (one for each face)
let cubeColor = 0x0000ff;
let innerBoxMaterials = [
  createLogoMaterial(cubeColor),
  createLogoMaterial(cubeColor),
  createLogoMaterial(cubeColor),
  createLogoMaterial(cubeColor),
  createLogoMaterial(cubeColor),
  createLogoMaterial(cubeColor),
];

function createBoxMaterial(color) {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
}

// Outer box
const outerBoxGeometry = new THREE.BoxGeometry(30, 20, 30);
let outerBoxColor = 0x00ffff; // Default color for the outer box
let outerBoxMaterials = [
  createBoxMaterial(outerBoxColor), // Right
  createBoxMaterial(outerBoxColor), // Left
  createBoxMaterial(outerBoxColor), // Top
  createBoxMaterial(outerBoxColor), // Bottom
  createBoxMaterial(outerBoxColor), // Front
  createBoxMaterial(outerBoxColor), // Back
];
const outerBox = new THREE.Mesh(outerBoxGeometry, outerBoxMaterials);
boxGroup.add(outerBox);

// Outer box lines
var outerBoxLinesGeometry = new THREE.EdgesGeometry(outerBox.geometry);
var outerBoxLinesMaterial = new THREE.LineBasicMaterial({ color: 0xffffff });
var outerBoxEdges = new THREE.LineSegments(
  outerBoxLinesGeometry,
  outerBoxLinesMaterial
);
boxGroup.add(outerBoxEdges); 

// Inner box
const dvdAspectRatio = 2.26282051;
const innerBoxGeometry = new THREE.BoxGeometry(
  dvdAspectRatio,
  1,
  dvdAspectRatio
);
const innerBox = new THREE.Mesh(innerBoxGeometry, innerBoxMaterials);
innerBox.position.set(
  - (outerBoxGeometry.parameters.width / 2 - innerBoxGeometry.parameters.width / 2),   // X: left
    (outerBoxGeometry.parameters.height / 2 - innerBoxGeometry.parameters.height / 2), // Y: top
  - (outerBoxGeometry.parameters.depth / 2 - innerBoxGeometry.parameters.depth / 2)    // Z: front
);
boxGroup.add(innerBox);

// Inner box lines
var innerBoxLinesGeometry = new THREE.EdgesGeometry(innerBox.geometry);
var innerBoxLinesMaterial = new THREE.LineBasicMaterial({ color: 0xffffff });
var innerBoxEdges = new THREE.LineSegments(
  innerBoxLinesGeometry,
  innerBoxLinesMaterial
);
boxGroup.add(innerBoxEdges); // Start with edges visible

// Text
// After scene setup:
let cornersHit = 0;
let counterMesh = null;
const fontLoader = new FontLoader();
fontLoader.load("./fonts/helvetiker_regular.typeface.json", (font) => {
  fontLoader.font = font; // Save for later
  const geometry = new TextGeometry(`Corners hit: ${cornersHit}`, {
    font: font,
    size: 2,
    height: 0.5,
    curveSegments: 12,
    bevelEnabled: false,
  });
  const material = new THREE.MeshMatcapMaterial({
    matcap: matcapTexture,
  });
  counterMesh = new THREE.Mesh(geometry, material);
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  const textWidth = box.max.x - box.min.x;
  counterMesh.position.set(-textWidth / 2, outerBoxGeometry.parameters.height / 2 + 3, 0);
  counterMesh.visible = guiOptions.showCounter; // <-- set visibility
  boxGroup.add(counterMesh);
});

function updateCounterText(font) {
  if (counterMesh) {
    // Properly dispose of geometry and material to prevent memory leaks
    if (counterMesh.geometry) counterMesh.geometry.dispose();
    if (counterMesh.material) counterMesh.material.dispose();
    boxGroup.remove(counterMesh);
  }
  const geometry = new TextGeometry(`Corners hit: ${cornersHit}`, {
    font: font,
    size: 2,
    height: 0.5,
    curveSegments: 15,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.02,
    bevelOffset: 0,
    bevelSegments: 4,
  });
  const material = new THREE.MeshMatcapMaterial({
    matcap: matcapTexture,
  });
  counterMesh = new THREE.Mesh(geometry, material);
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  const textWidth = box.max.x - box.min.x;
  counterMesh.position.set(-textWidth / 2, outerBoxGeometry.parameters.height / 2 + 3, 0);
  counterMesh.visible = guiOptions.showCounter;
  boxGroup.add(counterMesh);
}

// GUI control for showing edges
const guiOptions = {
  showEdges: false, // Start with edges hidden
  sound: 0,         // Sound off by default
  showCounter: true, // Show counter text by default
  showPosePoints: false // Show pose keypoints
};
outerBoxEdges.visible = true;
innerBoxEdges.visible = guiOptions.showEdges;
gui.add(guiOptions, "showEdges").name("Always Show edges").onChange((value) => {
  innerBoxEdges.visible = value;
});
gui.add(guiOptions, "showCounter").name("Show Counter").onChange((value) => {
  if (counterMesh) {
    counterMesh.visible = value;
  }
});
gui.add(guiOptions, "showPosePoints").name("Show Pose Points").onChange((value) => {
  posePointsGroup.visible = value;
});
gui.add(guiOptions, "sound", 0, 1, 0.01).name("Sound Volume");

// Event listener for window resize
window.addEventListener("resize", () => {
  // Update sizes
  sizes.width = window.innerWidth;
  sizes.height = window.innerHeight;

  // Update camera
  camera.aspect = sizes.width / sizes.height;
  camera.updateProjectionMatrix();

  // Update renderer
  renderer.setSize(sizes.width, sizes.height);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
});

// Camera
const camera = new THREE.PerspectiveCamera(
  75,
  sizes.width / sizes.height,
  0.1,
  1000
);
camera.position.set(0, 0, 37.5); 
camera.lookAt(0, 0, 0);
scene.add(camera);

// Controls
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;

// Show outer box edges when user rotates
let edgeTimeout = null;

// Renderer
const renderer = new THREE.WebGLRenderer({
  canvas: canvas,
});
renderer.setSize(sizes.width, sizes.height);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

// Velocity vector
const xInitialVelocity = .04;
const yInitialVelocity = .03;
const zInitialVelocity = .05;

const velocityVector = new THREE.Vector3(
  xInitialVelocity,
  yInitialVelocity,
  zInitialVelocity
);

// Target velocities for smooth transitions
let targetVelocityMultiplier = 1.0;
let currentVelocityMultiplier = 1.0;
// Axis-specific randomness factors
const axisRandomness = {
  x: 0.8 + Math.random() * 0.4,  // 0.8 to 1.2
  y: 0.8 + Math.random() * 0.4,  // 0.8 to 1.2
  z: 0.8 + Math.random() * 0.4   // 0.8 to 1.2
};

gui.add(velocityVector, "x").min(0).max(1).step(0.1).name("x velocity");
gui.add(velocityVector, "y").min(0).max(1).step(0.1).name("y velocity");
gui.add(velocityVector, "z").min(0).max(1).step(0.1).name("z velocity");

// Target camera position for the top-left-front corner view
const targetCamera = new THREE.Vector3(-20, 15, 37.5); // left, up, out (was 60, now halfway: (15 + 60) / 2 = 37.5)
const baseCameraZ = 37.5; // Base Z position
const zoomDistance = 15; // How much to zoom in when close

// Animation state for intro
let introStart = performance.now();
const introHold = 3000; // Hold at start for 3 seconds
const introDuration = 5000; 
let introDone = true; // Skip intro animation

const bounceSounds = [];
for (let i = 1; i <= 19; i++) {
  const audio = new Audio(`./bounce${i}.wav`);
  bounceSounds.push(audio);
}

function playBounceSoundForFace(faceIdx) {
  const soundIdx = faceIdx % bounceSounds.length;
  const sound = bounceSounds[soundIdx].cloneNode();
  sound.volume = guiOptions.sound; // Set volume from slider
  sound.currentTime = 0;
  if (guiOptions.sound > 0) {
    sound.play();
  }
}

// Animate
const clock = new THREE.Clock();
let wallFade = [0, 0, 0, 0, 0, 0]; // One for each face
const fadeDuration = 0.5; // seconds

const tick = () => {
  // Update face tracking
  updateFaceTracking();
  
  // Smoothly rotate outer box to face the person (using smoothed position)
  const targetRotationY = smoothedFacePosition.x * Math.PI * 0.3; // Max 54 degrees left/right
  const targetRotationX = -smoothedFacePosition.y * Math.PI * 0.05; // Very minimal tilt to keep front faces visible
  
  smoothedRotation.x += (targetRotationX - smoothedRotation.x) * rotationSmoothing;
  smoothedRotation.y += (targetRotationY - smoothedRotation.y) * rotationSmoothing;
  
  boxGroup.rotation.x = smoothedRotation.x;
  boxGroup.rotation.y = smoothedRotation.y;
  
  // Adjust velocity based on distance (1 foot = very slow, 10+ feet = normal)
  // Map distance 1-10 feet to multiplier 0.1-1.0 (using smoothed distance)
  targetVelocityMultiplier = Math.max(0.1, Math.min(1.0, (smoothedFacePosition.distance - 1) / 9));
  
  // Zoom camera based on distance (closer = zoom in)
  // Use logarithmic scale for more dramatic zoom at close distances
  if (introDone) {
    // Map distance 1-10 feet with logarithmic scaling
    // At 10 feet: minimal zoom
    // At 2.5 feet: moderate zoom starts
    // At 1 foot: maximum zoom (very dramatic)
    const normalizedDistance = (smoothedFacePosition.distance - 1) / 9; // 0 at 1ft, 1 at 10ft
    // Apply inverse exponential for log-like effect (more zoom closer)
    const zoomFactor = 1 - Math.pow(normalizedDistance, 0.3); // Power < 1 creates log curve
    const targetZ = baseCameraZ - (zoomDistance * zoomFactor);
    camera.position.z += (targetZ - camera.position.z) * 0.05; // Smooth zoom
  }
  
  // Smooth velocity changes
  currentVelocityMultiplier += (targetVelocityMultiplier - currentVelocityMultiplier) * velocitySmoothing;
  
  let bounced = false;
  let hitWalls = []; // Track all hit walls

  // X walls (right/left)
  const xLimit =
    Math.abs(
      outerBox.position.x +
        outerBoxGeometry.parameters.width / 2 -
        innerBoxGeometry.parameters.width / 2
    );
  if (Math.abs(innerBox.position.x) >= xLimit) {
    velocityVector.x = -velocityVector.x;
    bounced = true;
    hitWalls.push(innerBox.position.x > 0 ? 0 : 1); // right : left
    // Clamp position
    innerBox.position.x = Math.sign(innerBox.position.x) * xLimit;
    innerBoxEdges.position.x = innerBox.position.x;
  }
  // Y walls (top/bottom)
  const yLimit =
    Math.abs(
      outerBox.position.y +
        outerBoxGeometry.parameters.height / 2 -
        innerBoxGeometry.parameters.height / 2
    );
  if (Math.abs(innerBox.position.y) >= yLimit) {
    velocityVector.y = -velocityVector.y;
    bounced = true;
    hitWalls.push(innerBox.position.y > 0 ? 2 : 3); // top : bottom
    // Clamp position
    innerBox.position.y = Math.sign(innerBox.position.y) * yLimit;
    innerBoxEdges.position.y = innerBox.position.y;
  }
  // Z walls (front/back)
  const zLimit =
    Math.abs(
      outerBox.position.z +
        outerBoxGeometry.parameters.depth / 2 -
        innerBoxGeometry.parameters.depth / 2
    );
  if (Math.abs(innerBox.position.z) >= zLimit) {
    velocityVector.z = -velocityVector.z;
    bounced = true;
    hitWalls.push(innerBox.position.z > 0 ? 4 : 5); // front : back
    // Clamp position
    innerBox.position.z = Math.sign(innerBox.position.z) * zLimit;
    innerBoxEdges.position.z = innerBox.position.z;
  }

  // Change color on bounce and trigger wall highlights
  if (bounced) {
    // Highlight all hit walls
    hitWalls.forEach((wallIdx) => {
      wallFade[wallIdx] = fadeDuration;
      outerBox.material[wallIdx].color.setHex(cubeColor);
      outerBox.material[wallIdx].opacity = 1.0;
    });

    cubeColor = getRandomColor();
    innerBox.material.forEach((mat) => (mat.color.setHex(cubeColor)));
  }

  if (guiOptions.sound) {
    if (hitWalls.length === 1) {
      playBounceSoundForFace(hitWalls[0]);
    }
    

    if (hitWalls.length === 2) {
      playBounceSoundForFace(10);
    }

    if (hitWalls.length === 3) {
      playBounceSoundForFace(9);
    }
  }

  if (hitWalls.length === 3 && fontLoader.font) {
    cornersHit++;
    updateCounterText(fontLoader.font);
  }

  // Fade out wall highlights
  const delta = clock.getDelta();
  for (let i = 0; i < 6; i++) {
    if (wallFade[i] > 0) {
      wallFade[i] -= delta;
      outerBox.material[i].opacity = wallFade[i] / fadeDuration; // Fades from 1 to 0
      if (wallFade[i] <= 0) {
        outerBox.material[i].color.setHex(0x00ffff);
        outerBox.material[i].opacity = 0;
      }
    }
  }

  // Apply velocity with distance-based multiplier and axis-specific randomness
  const adjustedVelocity = new THREE.Vector3(
    velocityVector.x * currentVelocityMultiplier * axisRandomness.x,
    velocityVector.y * currentVelocityMultiplier * axisRandomness.y,
    velocityVector.z * currentVelocityMultiplier * axisRandomness.z
  );
  
  innerBox.position.add(adjustedVelocity);
  innerBoxEdges.position.add(adjustedVelocity);

  outerBoxEdges.position.set(0, 0, 0);
  outerBoxEdges.rotation.set(0, 0, 0);

  // Update controls
  controls.update();

  // Render
  renderer.render(scene, camera);

  // Call tick again on the next frame
  window.requestAnimationFrame(tick);
};

tick();
