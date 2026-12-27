import { Router } from 'express';
import { docsIndexHandler, docsProxyHandler } from './docs.controller';

const router = Router();

router.get('/', docsIndexHandler);
router.use('/:name', docsProxyHandler);

export default router;