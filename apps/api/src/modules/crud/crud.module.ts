import { Module } from '@nestjs/common';
import { crudController, CrudService } from './crud.factory';
import { CRUD_DEFINITIONS } from './crud.definitions';
import { CrudMetaController } from './crud.meta';

@Module({
  controllers: [CrudMetaController, ...CRUD_DEFINITIONS.map(crudController)],
  providers: [CrudService],
  exports: [CrudService],
})
export class CrudModule {}
