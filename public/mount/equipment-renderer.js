import * as THREE from './three.module.js';
import { RoomEnvironment } from './addons/environments/RoomEnvironment.js';

// One small procedural studio environment, with no downloaded HDR/textures or dynamic shadows.
export function configureEquipmentRenderer(renderer, scene) {
    // The Stellarium host owns the drawing buffer, including its pixel ratio.
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    const halfFloatRenderable = renderer.capabilities.isWebGL2
        ? renderer.extensions.has('EXT_color_buffer_float')
        : renderer.extensions.has('EXT_color_buffer_half_float');
    if (!halfFloatRenderable) return; // Older GPUs retain the existing direct-light fallback.
    const room = new RoomEnvironment();
    const generator = new THREE.PMREMGenerator(renderer);
    try {
        const environment = generator.fromScene(room, 0.04);
        scene.environment = environment.texture;
        // Keep the target alive for the lifetime of the scene; WebView destruction releases it.
        scene.userData.equipmentEnvironment = environment;
    } catch (error) {
        console.warn('Equipment environment unavailable; using scene lights', error);
    } finally {
        room.dispose();
        generator.dispose();
    }
}
