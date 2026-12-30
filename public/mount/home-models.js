export const HOME_MODELS = Object.freeze({
    EQ5: {path:'./EQ5-MODEL.glb',polar:'Polar',ra:'RA',dec:'DEC',polarAxis:[0,0,1],raAxis:[1,0,0],decAxis:[0,1,0]},
    DOB: {path:'./models/DOB.glb',ra:'Azimuth',dec:'Altitude',raAxis:[0,1,0],decAxis:[1,0,0],idleAltitude:50},
    ALTAZ: {path:'./models/ALTAZ.glb',ra:'Azimuth',dec:'Altitude',raAxis:[0,1,0],decAxis:[1,0,0],idleAltitude:25},
    HARMONIC: {path:'./models/HARMONIC.glb',polar:'Polar',ra:'RA',dec:'DEC',polarAxis:[1,0,0],raAxis:[0,0,-1],decAxis:[0,1,0]}
});
export function homeModelId(id){return Object.prototype.hasOwnProperty.call(HOME_MODELS,id)?id:'EQ5';}
export function homeModelAngles(id,polar,ra,dec,altitude,azimuth){
    const config=HOME_MODELS[homeModelId(id)];
    if(config.idleAltitude!==undefined){
        // :GA / :GZ are physical altitude / north-through-east azimuth.
        // Neutral tube points -Z; clockwise azimuth is negative local Y.
        return {polar:0,ra:Number.isFinite(azimuth)?-azimuth:0,dec:Number.isFinite(altitude)?altitude:config.idleAltitude};
    }
    // Keep the existing mechanical-axis conversion (90 - :GX42/43) for GEMs.
    return {polar,ra,dec};
}
