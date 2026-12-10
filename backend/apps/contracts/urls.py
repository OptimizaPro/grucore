from django.urls import path

from . import views

urlpatterns = [
    path('<int:project_pk>/contracts/', views.ContractListCreateView.as_view()),
    path('<int:project_pk>/contracts/<int:pk>/', views.ContractDetailView.as_view()),
    path('<int:project_pk>/contracts/<int:pk>/<str:action>/', views.ContractActionView.as_view()),
]
