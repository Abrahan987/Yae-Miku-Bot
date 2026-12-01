import { makeLibSignalRepository } from 'baileys/lib/Signal/libsignal.js';

export function makeBaileysSignalRepository(
    auth: any,
    logger: any,
    pnToLidFunc: any,
    getUSyncDevices: any
): any {
    return makeLibSignalRepository(auth, logger, pnToLidFunc, getUSyncDevices, {
        engine: 'js'
    });
}
