import { Injectable } from '@angular/core';
import { Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, Observable } from 'rxjs';
import { catchError, map } from 'rxjs/operators';

import { environment } from '../../environments/environment';
import { User,LoginResponse } from '../_models';
import {ProjectCurrency,Project} from '../login/login.model'

@Injectable({
  providedIn: 'root'
})
export class LoginService {
  baseUrl = '';
  private userSubject: BehaviorSubject<User>;
  private projectCurrencySubject : BehaviorSubject<ProjectCurrency>;
  private projectSubject : BehaviorSubject<Project>;

  public user: Observable<User>;
  public projectCurrency : Observable<ProjectCurrency>;
  public project : Observable<Project>;

  constructor( private router: Router, private http: HttpClient) { 
      this.baseUrl = environment.baseApiUrl + "api/";
      // earlier versions kept the user's password in the browser: remove it
      const savedUser = JSON.parse(localStorage.getItem('user'));
      if (savedUser && 'usrPwd' in savedUser) {
        delete savedUser.usrPwd;
        localStorage.setItem('user', JSON.stringify(savedUser));
      }
      this.userSubject = new BehaviorSubject<User>(savedUser);
      this.projectCurrencySubject = new BehaviorSubject<ProjectCurrency>(JSON.parse(localStorage.getItem('currency')));
      this.projectSubject = new BehaviorSubject<Project>(JSON.parse(localStorage.getItem('projectName')));

      this.user = this.userSubject.asObservable();
      this.projectCurrency = this.projectCurrencySubject.asObservable();
      this.project=this.projectSubject.asObservable();
    }

  public get userValue(): User {
      return this.userSubject.value;
  }

  public get projectCurrencyValue() : ProjectCurrency 
  {
    return this.projectCurrencySubject.value;
  }

  public get projectNameValue() : Project
  {
    return this.projectSubject.value;
  }

  login(username : string, password : string, projSeq : number) {
    return this.http.post<LoginResponse>(
      environment.baseApiUrl + 'api/Logon/GetLogin?user=' + username + '&pass=' + password + '&projSeq=' + projSeq, null)
        .pipe(map(resp => {
            // store user details and jwt token in local storage to keep user logged in between page refreshes
            localStorage.setItem('user', JSON.stringify(resp.user));
            this.userSubject.next(resp.user);
            return resp;
        }));
  }

  logout(){
      // remove user from local storage and set current user to null
      localStorage.removeItem('user');
      localStorage.removeItem('currency');
      this.userSubject.next(null);
      this.projectCurrencySubject.next(null);
      this.router.navigate(['/login']);
  }

  getProjectCountries(): Observable<any> 
  {
    return this.http.get(this.baseUrl + 'Logon/GetProjectCountries').pipe(
        map(res => res), catchError(this.handleError)
    );
  }

  getProjectCurrency(projSeq : number)
  {
    return this.http.get<ProjectCurrency>(environment.baseApiUrl + 'api/Logon/GetProjectCurrency?projSeq=' + projSeq)
    .pipe(map(currency => {
        // store user details and jwt token in local storage to keep user logged in between page refreshes
        localStorage.setItem('currency', JSON.stringify(currency));
        this.projectCurrencySubject.next(currency);
        return currency;
    }));
  }

  getProjects(dbSeq : number): Observable<any> 
  {
    return this.http.get(this.baseUrl + 'Logon/GetProjects?dbSeq=' + dbSeq)
    .pipe(map(res => res), catchError(this.handleError)
    );

    //     return this.http.get(this.baseUrl + 'Logon/GetProjects?dbSeq=' + dbSeq)
    // .pipe(map(proj => {
    //   localStorage.setItem('projectName', JSON.stringify(proj));
    // }), catchError(this.handleError));
  }

  handleError(error: any): Promise<any> {
    console.error('An error occurred', error);
    return Promise.reject(error.message || error);
  }

  //AH22122024
  CheckConnection(CostDbConn: string): Observable<any> {
    let TSDbConn= this.userValue?.usrLoggedTSConnString;
    return this.http.post(this.baseUrl + 'CheckConnection/CheckConnections?CostDbConn='+CostDbConn + '&TSDbConn='+ TSDbConn, null).pipe(
      map(res => res), catchError(this.handleError)
    );
  ///AH22122024
}

}
