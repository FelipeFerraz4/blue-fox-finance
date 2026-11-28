import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import {
  AnalyticsBasis,
  AnalyticsOverview,
  ItemAnalysisResult,
  ItemCatalogEntry,
  StoreAnalysisResult,
  StoreCatalogEntry,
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

  analyzeItem(q: string, year?: number | null): Observable<ItemAnalysisResult> {
    let params = new HttpParams().set('q', q);
    if (year) {
      params = params.set('year', year);
    }
    return this.http.get<ItemAnalysisResult>(`${this.baseUrl}/item-search`, { params });
  }

  getStoreCatalog(): Observable<StoreCatalogEntry[]> {
    return this.http.get<StoreCatalogEntry[]>(`${this.baseUrl}/stores`);
  }

  analyzeStore(q: string, year?: number | null): Observable<StoreAnalysisResult> {
    let params = new HttpParams().set('q', q);
    if (year) {
      params = params.set('year', year);
    }
    return this.http.get<StoreAnalysisResult>(`${this.baseUrl}/store-search`, { params });
  }
}
