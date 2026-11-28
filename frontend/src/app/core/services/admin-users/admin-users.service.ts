import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import {
  AdminUser,
  AdminUsersResponse,
  CreateAdminUserDto,
  UpdateAdminUserDto,
} from '../../../shared/model/types/admin-user.model';
import { environment } from '../../../../environments/environment';

/** CRUD completo de usuários no Keycloak + banco (só ROLE_FINANCE_ADMIN). */
@Injectable({
  providedIn: 'root',
})
export class AdminUsersService {
  private readonly baseUrl = `${environment.apiUrl}/admin/users`;

  constructor(private readonly http: HttpClient) {}

  list(): Observable<AdminUsersResponse> {
    return this.http.get<AdminUsersResponse>(this.baseUrl);
  }

  getOne(id: string): Observable<AdminUser> {
    return this.http.get<AdminUser>(`${this.baseUrl}/${id}`);
  }

  create(dto: CreateAdminUserDto): Observable<AdminUser> {
    return this.http.post<AdminUser>(this.baseUrl, dto);
  }

  update(id: string, dto: UpdateAdminUserDto): Observable<AdminUser> {
    return this.http.put<AdminUser>(`${this.baseUrl}/${id}`, dto);
  }

  setStatus(id: string, ativo: boolean): Observable<AdminUser> {
    return this.http.patch<AdminUser>(`${this.baseUrl}/${id}/status`, { ativo });
  }

  resetPassword(id: string, senhaTemporaria: string): Observable<AdminUser> {
    return this.http.post<AdminUser>(`${this.baseUrl}/${id}/reset-password`, {
      senhaTemporaria,
    });
  }

  delete(id: string): Observable<{ deleted: boolean; id: string }> {
    return this.http.delete<{ deleted: boolean; id: string }>(`${this.baseUrl}/${id}`);
  }
}
