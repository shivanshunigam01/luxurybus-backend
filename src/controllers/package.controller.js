import { asyncHandler } from '../utils/asyncHandler.js';
import * as Packages from '../services/package.service.js';

export const publicList = asyncHandler(async (req, res) => res.json(await Packages.listPublic(req.query)));
export const publicBySlug = asyncHandler(async (req, res) => res.json(await Packages.getPublic(req.params.slug)));
export const enquire = asyncHandler(async (req, res) => res.status(201).json(await Packages.enquire(req.validated.params.slug, req.validated.body, req.user)));
export const adminList = asyncHandler(async (req, res) => res.json(await Packages.listAdmin(req.query)));
export const adminCreate = asyncHandler(async (req, res) => res.status(201).json(await Packages.save(null, req.validated.body, req.files)));
export const adminUpdate = asyncHandler(async (req, res) => res.json(await Packages.save(req.params.id, req.validated.body, req.files)));
export const adminDelete = asyncHandler(async (req, res) => res.json(await Packages.remove(req.params.id)));
