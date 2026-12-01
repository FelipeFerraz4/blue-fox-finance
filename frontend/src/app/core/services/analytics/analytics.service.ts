import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import {
  AnalysisGroup,
  AnalysisGroupType,
  AnalyticsBasis,
  AnalyticsOverview,
  CreateAnalysisGroupDto,
  ItemAnalysisResult,
  ItemCatalogEntry,
  StoreAnalysisResult,
  StoreCatalogEntry,
  UpdateAnalysisGroupDto,
} from '../../../shared/model/types/analytics.model';
import { environment } from '../../../../environments/environment';

@Injectable({
  providedIn: 'root',
})
export class AnalyticsService {
  private readonly baseUrl = `${environment.apiUrl}/analytics`;

  constructor(private readonly http: HttpClient) {}

  getOverview(year: number, basis: AnalyticsBasis): Observable<AnalyticsOverview> {
    const params = new HttpParams().set('year', year).set('basis', basis);
    return this.http.get<AnalyticsOverview>(this.baseUrl, { params });
  }

  getItemCatalog(): Observable<ItemCatalogEntry[]> {
    return this.http.get<ItemCatalogEntry[]>(`${this.baseUrl}/items`);
  }

  analyzeItem(
    q: string,
    year?: number | null,
    items?: string[],
    groupId?: string | null,
  ): Observable<ItemAnalysisResult> {
    let params = new HttpParams();
    if (q) params = params.set('q', q);
    if (year) params = params.set('year', year);
    if (groupId) params = params.set('groupId', groupId);
    if (items && items.length > 0) {
      params = params.set('items', items.join('||'));
    }
    return this.http.get<ItemAnalysisResult>(`${this.baseUrl}/item-search`, { params });
  }

  getStoreCatalog(): Observable<StoreCatalogEntry[]> {
    return this.http.get<StoreCatalogEntry[]>(`${this.baseUrl}/stores`);
  }

  analyzeStore(
    q: string,
    year?: number | null,
    items?: string[],
    groupId?: string | null,
  ): Observable<StoreAnalysisResult> {
    let params = new HttpParams();
    if (q) params = params.set('q', q);
    if (year) params = params.set('year', year);
    if (groupId) params = params.set('groupId', groupId);
    if (items && items.length > 0) {
      params = params.set('items', items.join('||'));
    }
    return this.http.get<StoreAnalysisResult>(`${this.baseUrl}/store-search`, { params });
  }

  listGroups(tipo?: AnalysisGroupType): Observable<AnalysisGroup[]> {
    let params = new HttpParams();
    if (tipo) params = params.set('tipo', tipo);
    return this.http.get<AnalysisGroup[]>(`${this.baseUrl}/groups`, { params });
  }

  createGroup(dto: CreateAnalysisGroupDto): Observable<AnalysisGroup> {
    return this.http.post<AnalysisGroup>(`${this.baseUrl}/groups`, dto);
  }

  updateGroup(id: string, dto: UpdateAnalysisGroupDto): Observable<AnalysisGroup> {
    return this.http.put<AnalysisGroup>(`${this.baseUrl}/groups/${id}`, dto);
  }

  deleteGroup(id: string): Observable<{ deleted: boolean; id: string }> {
    return this.http.delete<{ deleted: boolean; id: string }>(`${this.baseUrl}/groups/${id}`);
  }
}
